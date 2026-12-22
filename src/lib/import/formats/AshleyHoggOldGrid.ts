/**
 * AshleyHoggOldGrid.ts - the grid of the old Ashley Hogg family (ash.* with the samples inside the file), read as its
 * player reads it (third-party/nuade/players/ashleyhogg/ah_old.c, ah_module.c). The tables are the operands of
 * `lea d16(pc)` instructions in the driver code.
 *
 * Voice i of a song starts at track_base + u32(songs + i * 4). A track entry is two bytes: transposition (int8) and
 * pattern number, or $81 restart, $80 stop, the fade command. A pattern number with bit 7 set is followed by a count of
 * plays. The pattern is at pattern_base + pattern_offsets[number & $7F]: a byte with bit 7 ends it; $62 release; $64 n
 * ticks per step; $63 n waits n steps; any other byte is a note followed by an instrument ($3F keeps the sounding one).
 * After a note or a wait an optional $65 x (sustain) and $60 hi lo (slide) follow. The next track entry is read on a tick
 * without an event, by one voice per tick; an event that finds the pattern still ended stops the song.
 *
 * One grid row is the greatest common divisor of all event times. A cell holds the stored note; the track transposition is
 * the layout's `playTranspose` (docs/FORMAT_TYPED_NOTE_GRID.md), 0 for an instrument that ignores it. A pattern played
 * again shows its notes at every play, all on one `noteBytes` offset. A release that a wait follows shows as a note off.
 * The grid ends where the player is in a state it was in before, so it loops as the player does.
 * Proof: __tests__/ashleyHoggTickExactNuade.test.ts.
 * shortcut: sustain, slide and release on a note, and a held note whose transposition changes on a wait, have no cell of
 * their own; add effect columns when a song on disk uses them.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual, type UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { ashleyHoggEncoder } from '@/engine/uade/encoders/AshleyHoggEncoder';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { carrierRows, emptyCell, gcd } from './SeanConnollyGrid';

const NUM_CHANNELS = 4;
export const ASHLEY_HOGG_ROWS_PER_PATTERN = 64;
const MAX_TICKS = 360000;
/** Iteration guards of the player (MAX_EVENTS, MAX_TRACK_ENTRIES). */
const MAX_EVENTS = 4096;
const MAX_ENTRIES = 64;
const SEARCH_LIMIT = 0x900;
const NO_INSTRUMENT = 0x3f;
const INSTRUMENT_BYTES = 0x2c;
const DEFAULT_MASTER = 0x3f;
/** The highest note byte an edit may write: $60 and up are commands. */
const MAX_NOTE = 0x5f;

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : -1);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const u32 = (b: Uint8Array, o: number): number => (o >= 0 && o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : -1);

/** Offset of the first even position where the words match (`null` = any word), or -1. */
function findWords(b: Uint8Array, words: Array<number | null>): number {
  for (let o = 0; o + words.length * 2 <= Math.min(b.length, SEARCH_LIMIT); o += 2) {
    if (words.every((w, i) => w === null || u16(b, o + i * 2) === w)) return o;
  }
  return -1;
}
const parse = (p: string): Array<number | null> => p.split(' ').map((w) => (w === 'xxxx' ? null : parseInt(w, 16)));
/** The table a `lea d16(pc)` in the pattern names: operand word `at` plus its signed displacement. */
function table(b: Uint8Array, p: string, at: number): number {
  const m = findWords(b, parse(p));
  return m < 0 ? -1 : m + at * 2 + s16(b, m + at * 2);
}

export interface AhOldTables {
  periods: number; instruments: number; trackBase: number; patternOffsets: number; patternBase: number;
  speeds: number; songs: number; restartOffset: boolean; fadeCommand: number;
  /** false: the oldest driver, where only voice 4 plays the song. */
  allVoices: boolean;
}

export function ashleyHoggOldTables(b: Uint8Array): AhOldTables | null {
  const pat = '47fa xxxx 2173 1000 0036 2173 1000 003e 47fa xxxx 220b';
  const t = {
    periods: table(b, '49fa xxxx e34a 3434 2000', 1),
    instruments: table(b, 'c2fc 002c 47fa xxxx d7c1', 3),
    trackBase: table(b, '45fa xxxx b5e8 0032', 1),
    patternOffsets: table(b, pat, 1),
    patternBase: table(b, pat, 9),
    speeds: table(b, '41fa xxxx 1970 0000 002f', 1),
    songs: table(b, '41fa xxxx e948 2970 0000 0032', 1),
    restartOffset: findWords(b, parse('2168 003a 0032')) < 0,
    allVoices: findWords(b, parse('be3c 0008')) < 0,
    fadeCommand: findWords(b, parse('0c12 0082')) >= 0 ? 0x82 : findWords(b, parse('0c12 003e')) >= 0 ? 0x3e : 0,
  };
  const ok = [t.periods, t.instruments, t.trackBase, t.patternOffsets, t.patternBase, t.speeds, t.songs].every((a) => a >= 0 && a < b.length);
  return ok && t.speeds > t.songs ? t : null;
}

/** Subsongs of the module: the song table ends at the speed table. */
export const ashleyHoggSubsongCount = (t: AhOldTables): number => Math.floor((t.speeds - t.songs) / 16);

interface Voice {
  track: number; restart: number; pattern: number; start: number; repeats: number;
  stepCount: number; stepTicks: number; wait: number; transpose: number;
  /** The sounding instrument adds the transposition to its note (the player starts out with one that does). */
  transposes: boolean;
}
interface AhEvent { voice: number; tick: number; at: number; byte: number; transpose: number; instrument: number }
interface Walk {
  events: AhEvent[]; offs: Array<{ voice: number; tick: number }>; ticks: number; rowTicks: number;
  loopTick: number; stops: boolean; blocks: Map<number, number>;
}

/** ah_old_start and ah_old_tick, sequencer part. Tick 0 is the player's second tick: its first one only loads the tracks. */
function walk(b: Uint8Array, t: AhOldTables, subsong: number): Walk {
  const u8 = (o: number): number => b[o] ?? 0; // the player reads 0 past the end
  const voices = Array.from({ length: NUM_CHANNELS }, (_, i): Voice => {
    const track = t.trackBase + u32(b, t.songs + subsong * 16 + i * 4);
    return { track, restart: track, pattern: 0, start: 0, repeats: 0, stepCount: 1, stepTicks: u8(t.speeds + subsong), wait: 0, transpose: 0, transposes: true };
  });
  const active = voices.flatMap((w, v) => (w.track !== t.trackBase && (t.allVoices || v === NUM_CHANNELS - 1) ? [v] : []));
  const events: AhEvent[] = [], offs: Walk['offs'] = [];
  const blocks = new Map<number, number>();
  const seen = new Map<string, number>();
  let master = DEFAULT_MASTER, fadeTicks = 0, fadeCount = 0, loaded = false;
  let tick = 0, end = MAX_TICKS, loopTick = 0, row = 0;

  const load = (w: Voice): void => {
    if (w.repeats !== 0 && --w.repeats !== 0) { w.pattern = w.start; return; }
    for (let guard = 0; guard < MAX_ENTRIES; guard++) {
      const first = u8(w.track), second = u8(w.track + 1);
      if (first === 0x81) w.track = w.restart + (t.restartOffset ? second : 0);
      else if (t.fadeCommand !== 0 && first === t.fadeCommand) {
        if (fadeTicks === 0) fadeTicks = fadeCount = second;
        w.track += 2;
      } else if (first === 0x80) return;
      else {
        loaded = true;
        w.transpose = (first << 24) >> 24;
        w.track += 2;
        w.pattern = w.start = t.patternBase + u32(b, t.patternOffsets + (second & 0x7f) * 4);
        if (second & 0x80) w.repeats = u8(w.track++);
        return;
      }
    }
  };
  /** false: the song stops. */
  const read = (w: Voice, voice: number): boolean => {
    let released = false;
    for (let guard = 0; guard < MAX_EVENTS; guard++) {
      const at = w.pattern, e = u8(at);
      if (e & 0x80) return false;
      if (e === 0x62) { w.pattern++; released = true; continue; }
      w.pattern += 2;
      if (e === 0x64) { w.stepCount = w.stepTicks = u8(at + 1); continue; }
      if (e === 0x63) {
        w.wait = u8(at + 1);
        if (released) offs.push({ voice, tick });
      } else {
        const instrument = u8(at + 1);
        if (instrument !== NO_INSTRUMENT) w.transposes = s16(b, t.instruments + instrument * INSTRUMENT_BYTES + 0x2a) < 0;
        events.push({ voice, tick, at, byte: e, transpose: w.transposes ? w.transpose : 0, instrument });
      }
      break;
    }
    if (u8(w.pattern) === 0x65) w.pattern += 2;
    if (u8(w.pattern) === 0x60) w.pattern += 3;
    // the byte after the event is read as well: it is the end byte after the last one
    blocks.set(w.start, Math.max(blocks.get(w.start) ?? 0, w.pattern + (u8(w.pattern) & 0x80 ? 1 : 0)));
    return true;
  };

  for (const v of active) load(voices[v]);
  for (; active.length && tick < end; tick++) {
    if (master === 0) return { events, offs, ticks: tick, rowTicks: gcd(row, tick) || 1, loopTick: 0, stops: true, blocks };
    if (fadeCount !== 0 && --fadeCount === 0) { fadeCount = fadeTicks; master--; }
    loaded = false;
    let due = false;
    for (const v of active) {
      const w = voices[v];
      w.stepCount = (w.stepCount - 1) & 0xff;
      if (w.stepCount === 0) {
        w.stepCount = w.stepTicks;
        if (w.wait === 0 || --w.wait === 0) {
          if (!read(w, v)) return { events, offs, ticks: tick, rowTicks: gcd(row, tick) || 1, loopTick: 0, stops: true, blocks };
          due = true;
          continue;
        }
      }
      if (!loaded && u8(w.pattern) & 0x80) load(w);
    }
    if (!due || end !== MAX_TICKS) continue;
    row = gcd(row, tick); // of all events, waits too: the loop border below is a pattern border of this row
    const key = JSON.stringify([voices, master, fadeTicks, fadeCount]), first = seen.get(key);
    seen.set(key, tick);
    if (first !== undefined) {
      // the loop starts on a pattern border: the rows up to there play once more
      const border = (row || 1) * ASHLEY_HOGG_ROWS_PER_PATTERN;
      loopTick = Math.ceil(first / border) * border;
      end = loopTick + tick - first;
    }
  }
  const inside = (e: { tick: number }): boolean => e.tick < end;
  return { events: events.filter(inside), offs: offs.filter(inside), ticks: active.length ? end : 0, rowTicks: gcd(row, end) || 1, loopTick, stops: false, blocks };
}

export interface AhPlacement {
  voice: number; tick: number;
  /** File offset of the note byte. */
  offset: number;
  /** The typed grid note, without `transpose`. */
  note: number;
  transpose: number;
  /** 1-based, 0 when the note keeps the sounding instrument. */
  instrument: number;
}
export interface AhOldGrid {
  patterns: Pattern[];
  layout: UADEVariablePatternLayout;
  placements: AhPlacement[];
  /** Releases on a wait: they show as a note off. */
  offs: Array<{ voice: number; tick: number }>;
  ticks: number;
  rowTicks: number;
  /** The tick the song goes on at after its last row. */
  loopTick: number;
  /** The song ends: the player plays nothing after the last row. */
  stops: boolean;
  /** Notes outside the period table: they have no cell. */
  unnamedNotes: number;
}

/** The pitch of an entry of the period table, or null where the player reads something that is no note. */
const pitchOf = (b: Uint8Array, t: AhOldTables, index: number): number | null => {
  const period = u16(b, t.periods + index * 2);
  return index < 0 || period <= 0 ? null : periodToPitch(period);
};

/** The grid and layout of `subsong` (0-based), or null when the module is no old-family one or plays no note. */
export function buildAshleyHoggOldGrid(b: Uint8Array, sourceFile = '', subsong = 0): AhOldGrid | null {
  const t = ashleyHoggOldTables(b);
  if (!t || subsong < 0 || subsong >= ashleyHoggSubsongCount(t)) return null;
  const R = ASHLEY_HOGG_ROWS_PER_PATTERN;
  const { events, offs, ticks, rowTicks, loopTick, stops, blocks: ranges } = walk(b, t, subsong);
  const rowCount = ticks / rowTicks;

  const lines: TrackerCell[][] = Array.from({ length: NUM_CHANNELS }, () => []);
  const placements: AhPlacement[] = [];
  let unnamedNotes = 0;
  for (const { voice, tick, at, byte, transpose, instrument } of events) {
    const pitch = pitchOf(b, t, byte);
    const note = pitch === null ? 0 : pitchToNoteValue(pitch);
    if (note === 0 || note >= NOTE_OFF_VALUE) { unnamedNotes++; continue; }
    const shown = instrument === NO_INSTRUMENT ? 0 : instrument + 1;
    lines[voice][tick / rowTicks] = { ...emptyCell(), note, instrument: shown };
    placements.push({ voice, tick, offset: at, note, transpose, instrument: shown });
  }
  if (!placements.length) return null;
  for (const { voice, tick } of offs) lines[voice][tick / rowTicks] = { ...emptyCell(), note: NOTE_OFF_VALUE };

  // Patterns that share bytes are one block.
  const blocks: Array<{ start: number; end: number }> = [];
  for (const [start, end] of [...ranges].sort((a, c) => a[0] - c[0])) {
    const last = blocks[blocks.length - 1];
    if (last && start < last.end) last.end = Math.max(last.end, end);
    else blocks.push({ start, end });
  }

  const patterns: Pattern[] = Array.from({ length: Math.ceil(rowCount / R) }, (_, p) => {
    const length = Math.min(R, rowCount - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: lines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => line[p * R + r] ?? emptyCell()),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CHANNELS, originalPatternCount: blocks.length, originalInstrumentCount: 0,
      },
    };
  });
  const trackMap = patterns.map(() => Array.from({ length: NUM_CHANNELS }, () => -1));
  const transposes = new Map<number, number>();
  const noteBytes = placements.map((pl) => {
    const row = pl.tick / rowTicks, pattern = Math.floor(row / R);
    if (trackMap[pattern][pl.voice] < 0) trackMap[pattern][pl.voice] = blocks.findIndex((x) => pl.offset >= x.start && pl.offset < x.end);
    transposes.set(row * NUM_CHANNELS + pl.voice, pl.transpose);
    return { pattern, channel: pl.voice, row: row % R, offset: pl.offset, note: pl.note, base: pl.note - b[pl.offset] };
  });
  const layout: UADEVariablePatternLayout = {
    formatId: 'ashleyHogg', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: R,
    moduleSize: b.length, encoder: ashleyHoggEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.end - x.start),
    trackMap,
    blockRows: blocks.map((x) => carrierRows(b, x.start, x.end - x.start)),
    propagateSharedCells: true,
    playTranspose: (pattern, row, channel) => transposes.get((pattern * R + row) * NUM_CHANNELS + channel) ?? 0,
    noteBytes,
  };
  return { patterns, layout, placements, offs, ticks, rowTicks, loopTick, stops, unnamedNotes };
}

/**
 * The module with the grid's note edits, and a warning for every edit that is not written (AshleyHoggExporter.ts saves
 * with it). exportedEditRefusal.ts looks a cell up by the warning's place.
 */
export function applyAshleyHoggGridEdits(source: Uint8Array, edited: readonly Pattern[], subsong = 0): { data: Uint8Array; patched: number; warnings: string[] } {
  const data = new Uint8Array(source);
  const base = buildAshleyHoggOldGrid(source, '', subsong);
  if (!base) return { data, patched: 0, warnings: ['the module is not an old Ashley Hogg module this grid can read'] };
  const R = ASHLEY_HOGG_ROWS_PER_PATTERN;
  const t = ashleyHoggOldTables(source)!;
  const warnings: string[] = [];
  const wanted = new Map<number, Set<number>>();
  const placed = new Map(base.placements.map((pl) => [(pl.tick / base.rowTicks) * NUM_CHANNELS + pl.voice, pl]));
  const transposes = new Map<number, Set<number>>();
  for (const pl of base.placements) transposes.set(pl.offset, (transposes.get(pl.offset) ?? new Set<number>()).add(pl.transpose));
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const refuse = (why: string): void => { warnings.push(`Ashley Hogg voice ${v + 1}, pattern ${p}, row ${r}: ${why}; it is not written`); };
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    const pl = placed.get((p * R + r) * NUM_CHANNELS + v);
    const note = cell.note ?? 0;
    if (pl && note !== pl.note) {
      const pitch = noteValueToPitch(note);
      const byte = source[pl.offset] + (pitch ?? 0) - noteValueToPitch(pl.note)!;
      if (note === 0 || note === NOTE_OFF_VALUE) refuse('a stored note can only be changed, not removed');
      else if (pitch === null || byte < 0 || byte > MAX_NOTE || pitchOf(source, t, byte) !== pitch) refuse('the note is outside the period table of the player');
      else if ([...transposes.get(pl.offset)!].some((n) => pitchOf(source, t, byte + n) !== pitch + n)) refuse('with the transposition of the track the note leaves the period table of the player');
      else wanted.set(pl.offset, (wanted.get(pl.offset) ?? new Set<number>()).add(byte));
    }
    if (!cellFieldsEqual(pl ? { ...cell, note: was.note } : cell, was)) {
      const volumeOrEffect = cell.volume || cell.effTyp || cell.eff || cell.effTyp2 || cell.eff2;
      refuse(volumeOrEffect ? 'volume and effect edits are refused: a note is followed only by its instrument'
        : pl ? 'only the note of this cell can change' : was.note === NOTE_OFF_VALUE ? 'the song releases the note here' : 'the module has no note stored for this');
    }
  })));
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size === 1) { data[offset] = [...bytes][0]; patched++; }
    else warnings.push(`note byte ${offset}: cells that play it were edited to different values; not written`);
  }
  return { data, patched, warnings };
}
