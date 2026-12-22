/**
 * MikeDaviesGrid.ts - the grid of the Mike Davies word-track drivers (md.), read as their player reads them
 * (third-party/nuade/players/mikedavies/mikedavies.c, md_module.c). The tables are the operands of the driver code; pointers
 * in the file are image addresses: offset = pointer - base.
 *
 * A subsong is four track pointers. A track holds words: a note (below $80) and its length in ticks, or a command: $94 track
 * end (the track starts again; the last play of a called track goes back to the main track), $95 call (plays, transpose, long
 * track), $9E loop start (count), $9D loop back, $FF restart the song, $FE stop, any other value an instrument (value & $7F).
 * A note plays period table[note + call transpose + instrument transpose]; note 0 gets no call transpose. A period below the
 * driver's lowest one starts nothing.
 *
 * One grid row is the greatest common divisor of all event times. A cell holds the note without its transposes, which are the
 * layout's `playTranspose` (docs/FORMAT_TYPED_NOTE_GRID.md). A track that is called again shows its notes at every play, all on
 * one `noteBytes` offset. Note 0 of an instrument with volume 0 is how the songs rest: it shows as a note off.
 * Proof: __tests__/mikeDaviesTickExactNuade.test.ts.
 * shortcut: the byte-track, three-pass and interpolating drivers have no grid; decode them when a song turns up.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual, type UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { mikeDaviesEncoder } from '@/engine/uade/encoders/MikeDaviesEncoder';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { carrierRows, emptyCell, gcd } from './SeanConnollyGrid';

const NUM_CHANNELS = 4;
export const MIKE_DAVIES_ROWS_PER_PATTERN = 64;
const MAX_TICKS = 360000;
/** Commands a voice may read before a note, or entries of one track, before the walk calls it stuck. */
const COMMAND_LIMIT = 20000;
const OP_MOVEM = 0x48e7fffe;
const OP_ENABLE = 0x33fc0001;
const CMD_END = 0x94;
const CMD_CALL = 0x95;
const CMD_LOOP_NEXT = 0x9d;
const CMD_LOOP_START = 0x9e;
const CMD_RESTART = 0xff;
const CMD_STOP = 0xfe;
const NO_TRACK = 0xffffffff;
const INSTRUMENT_BYTES = 24;
/** Period table offset of each supported driver, and the lowest period it plays: Strider, Strider II, Dynasty Wars, Die Hard II, Indiana Jones. */
const MIN_PERIODS = new Map([[0x598, 0x7c], [0x59c, 0x7c], [0x4aa, 0x70], [0x4ac, 0x7c], [0x4ae, 0x7c]]);

const u16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : -1);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const u32 = (b: Uint8Array, o: number): number => (o >= 0 && o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : -1);

function findWord(b: Uint8Array, from: number, w: number): number {
  for (let o = from; o + 1 < b.length; o += 2) if (u16(b, o) === w) return o;
  return -1;
}
function findLong(b: Uint8Array, from: number, v: number): number {
  for (let o = from; o + 3 < b.length; o += 2) if (u32(b, o) === v >>> 0) return o;
  return -1;
}

export interface MdTables {
  base: number; subsongs: number; subsongCount: number; instruments: number; instrumentsLimit: number; periods: number;
  /** A period below this starts nothing. */
  minPeriod: number;
}

/** The tables named by the operands of the driver code, or null when the module is not a supported version. */
export function mikeDaviesTables(b: Uint8Array): MdTables | null {
  const init = findLong(b, 0, OP_MOVEM);
  if (init < 0) return null;
  const en = findLong(b, init, OP_ENABLE);
  if (en < 0) return null;
  const base = u32(b, en + 4);
  let at = findWord(b, en + 4, 0x41f9);
  if (at < 0) return null;
  const subsongsOp = at + 2;
  at = findWord(b, subsongsOp, 0xb1fc);
  if (at < 0) return null;
  const subsongsEndOp = at + 2;
  at = findWord(b, subsongsEndOp, 0x41f9);
  if (at < 0) return null;
  at = findWord(b, at + 2, 0xb1fc);
  if (at < 0) return null;
  at = findWord(b, at + 2, 0x303c);
  if (at < 0) return null;
  let tick = -1;
  for (let from = at + 2; (tick = findLong(b, from, OP_MOVEM)) >= 0; from = tick + 2) if (u16(b, tick + 8) === 0x6100) break;
  if (tick < 0) return null;
  at = findWord(b, tick, 0x41f9);
  if (at < 0) return null;
  const instOp = at + 2;
  at = findWord(b, instOp, 0xb1fc);
  if (at < 0) return null;
  const instEndOp = at + 2;
  at = findWord(b, instEndOp, 0x4bf9);
  if (at < 0) return null;
  const subsongs = u32(b, subsongsOp) - base;
  const subsongCount = Math.floor((u32(b, subsongsEndOp) - u32(b, subsongsOp)) / 16);
  const periods = u32(b, at + 2) - base;
  const minPeriod = MIN_PERIODS.get(periods);
  if (minPeriod === undefined || subsongCount < 1 || subsongCount > 0x800) return null;
  const tables = { base, subsongs, subsongCount, instruments: u32(b, instOp) - base, instrumentsLimit: u32(b, instEndOp) - base, periods, minPeriod };
  if (subsongs < 0 || subsongs + subsongCount * 16 > b.length || tables.instruments < 0 || tables.instrumentsLimit > b.length) return null;
  return tables;
}

/** Subsongs of the module; 0 when it is not a supported version. */
export const mikeDaviesSubsongCount = (b: Uint8Array): number => mikeDaviesTables(b)?.subsongCount ?? 0;

/** The record of an instrument number: a number past the table is instrument 0. */
function instrumentRecord(t: MdTables, index: number): { index: number; at: number } {
  const at = t.instruments + index * INSTRUMENT_BYTES;
  return at >= t.instrumentsLimit ? { index: 0, at: t.instruments } : { index, at };
}

/** The pitch (1 = C-0) a note word plays under its transposes, or null when the driver starts nothing for it. */
function pitchOf(b: Uint8Array, t: MdTables, word: number, transpose: number): number | null {
  const period = u16(b, t.periods + ((((word + transpose) * 2) << 16) >> 16));
  return period >= t.minPeriod ? periodToPitch(period) : null;
}

/** The bytes of the track at `start` up to and with its last command, and the tracks it calls. */
function trackExtent(b: Uint8Array, t: MdTables, start: number): { end: number; calls: number[] } {
  const calls: number[] = [];
  let p = start;
  for (let n = 0; n < COMMAND_LIMIT; n++) {
    const code = u16(b, p);
    if (code < 0) return { end: b.length, calls };
    if (code === CMD_CALL) calls.push(u32(b, p + 6) - t.base);
    p += code < 0x80 || code === CMD_LOOP_START ? 4 : code === CMD_CALL ? 10 : 2;
    if (code === CMD_END || code === CMD_RESTART || code === CMD_STOP) break;
  }
  return { end: Math.min(p, b.length), calls };
}

export interface MdPlacement {
  voice: number; tick: number;
  /** File offset of the low byte of the note word. */
  offset: number;
  /** The typed grid note: the sounding note minus `transpose`. */
  note: number;
  transpose: number;
  /** note - stored word. */
  delta: number;
  /** 1-based, 0 before the first instrument command. */
  instrument: number;
}

interface Track { start: number; pos: number; loopCount: number; loopPos: number; transpose: number }
interface Voice { main: Track | null; called: Track | null; repeats: number; duration: number; instrument: number; instrumentTranspose: number; silent: boolean }
interface MdEvent { voice: number; tick: number; at: number; word: number; transpose: number; instrument: number; silent: boolean }

const newTrack = (start: number): Track => ({ start, pos: 0, loopCount: 0, loopPos: 0, transpose: 0 });

/** fetch_note and play_note of one voice: its next event, or why the song leaves the tick there. */
function fetch(b: Uint8Array, t: MdTables, w: Voice): Omit<MdEvent, 'voice' | 'tick'> | 'restart' | 'stop' | 'fault' {
  for (let guard = 0; guard < COMMAND_LIMIT; guard++) {
    const track = w.called ?? w.main;
    if (!track) return 'fault';
    const at = track.start + ((track.pos << 16) >> 16), code = u16(b, at);
    if (code < 0) return 'fault';
    if (code < 0x80) {
      const length = u16(b, at + 2);
      if (length < 0) return 'fault';
      w.duration = length || 0x10000;
      track.pos += 4;
      return { at, word: code, transpose: (code ? track.transpose : 0) + w.instrumentTranspose, instrument: w.instrument, silent: w.silent };
    }
    if (code === CMD_RESTART) return 'restart';
    if (code === CMD_STOP) return 'stop';
    if (code === CMD_END) {
      track.pos = 0;
      w.repeats = (w.repeats - 1) & 0xffff;
      if (w.repeats === 0) { if (w.called) w.called = null; else w.main = null; }
    } else if (code === CMD_CALL) {
      w.repeats = u16(b, at + 2);
      // the position and the loop of the second track stay as the last call left them
      w.called = { ...(w.called ?? newTrack(0)), start: u32(b, at + 6) - t.base, transpose: s16(b, at + 4) };
      if (w.main) w.main.pos += 10;
    } else if (code === CMD_LOOP_NEXT) {
      track.loopCount = (track.loopCount - 1) & 0xffff;
      track.pos = track.loopCount === 0 ? track.pos + 2 : track.loopPos;
    } else if (code === CMD_LOOP_START) {
      track.loopCount = u16(b, at + 2);
      track.pos += 4;
      track.loopPos = track.pos;
    } else {
      const record = instrumentRecord(t, code & 0x7f);
      w.instrument = record.index + 1;
      w.instrumentTranspose = s16(b, record.at + 18);
      w.silent = u16(b, record.at + 14) === 0;
      track.pos += 2;
    }
  }
  return 'fault';
}

interface Walk { events: MdEvent[]; ticks: number; loopTick: number; stops: boolean }

/** The events of a subsong until a voice restarts or stops it, or all voices are in a state they were in before. */
function walk(b: Uint8Array, t: MdTables, subsong: number): Walk {
  const voices = Array.from({ length: NUM_CHANNELS }, (_, v): Voice => {
    const pointer = u32(b, t.subsongs + subsong * 16 + v * 4);
    return { main: pointer === NO_TRACK ? null : newTrack(pointer - t.base), called: null, repeats: 0, duration: 1, instrument: 0, instrumentTranspose: 0, silent: false };
  });
  const active = voices.flatMap((w, v) => (w.main ? [v] : []));
  const events: MdEvent[] = [];
  const seen = new Map<string, number>();
  const border = (row: number, tick: number): number => Math.ceil(tick / row) * row;
  let tick = -1, end = MAX_TICKS, loopTick = 0;
  while (active.length) {
    const wait = Math.min(...active.map((v) => voices[v].duration));
    tick += wait;
    if (tick >= end) break;
    for (const v of active) voices[v].duration -= wait;
    const due: MdEvent[] = [];
    for (const v of active) {
      if (voices[v].duration !== 0) continue;
      const event = fetch(b, t, voices[v]);
      // what the other voices read in this tick is thrown away with it
      if (typeof event === 'string') return { events, ticks: tick, loopTick: 0, stops: event !== 'restart' };
      due.push({ ...event, voice: v, tick });
    }
    events.push(...due);
    if (end !== MAX_TICKS) continue;
    const key = JSON.stringify(voices), first = seen.get(key);
    seen.set(key, tick);
    if (first !== undefined) {
      // the loop starts on a pattern border: the rows up to there play once more
      const row = events.reduce((g, e) => gcd(g, e.tick), 0) || 1;
      loopTick = border(row * MIKE_DAVIES_ROWS_PER_PATTERN, first);
      end = loopTick + tick - first;
      if (end <= tick) break;
    }
  }
  return { events: events.filter((e) => e.tick < end), ticks: active.length ? end : 0, loopTick, stops: false };
}

export interface MdGrid {
  patterns: Pattern[];
  layout: UADEVariablePatternLayout;
  placements: MdPlacement[];
  /** Notes 0 of an instrument with volume 0: they show as a note off. */
  rests: Array<{ voice: number; tick: number }>;
  ticks: number;
  /** Ticks of one row. */
  rowTicks: number;
  /** The tick the song goes on at after its last row. */
  loopTick: number;
  /** The song ends with a stop command: the player plays nothing after the last row. */
  stops: boolean;
  /** Events with no cell because their period is below the driver's lowest one: the driver starts nothing. */
  unheard: Array<{ voice: number; tick: number }>;
  /** Notes the grid has no name for: they have no cell. */
  unnamedNotes: number;
}

/** The grid and layout of `subsong` (0-based), or null when the module is not a supported version or plays no note. */
export function buildMikeDaviesGrid(b: Uint8Array, sourceFile = '', subsong = 0): MdGrid | null {
  const t = mikeDaviesTables(b);
  if (!t || subsong < 0 || subsong >= t.subsongCount) return null;
  const R = MIKE_DAVIES_ROWS_PER_PATTERN;
  const { events, ticks, loopTick, stops } = walk(b, t, subsong);
  const rowTicks = events.reduce((g, e) => gcd(g, e.tick), ticks) || 1;
  const rowCount = ticks / rowTicks;

  const lines: TrackerCell[][] = Array.from({ length: NUM_CHANNELS }, () => []);
  const placements: MdPlacement[] = [];
  const rests: MdGrid['rests'] = [], unheard: MdGrid['unheard'] = [];
  let unnamedNotes = 0;
  for (const { voice, tick, at, word, transpose, instrument, silent } of events) {
    const pitch = pitchOf(b, t, word, transpose);
    if (pitch === null) { unheard.push({ voice, tick }); continue; }
    const row = tick / rowTicks;
    if (word === 0 && silent) {
      lines[voice][row] = { ...emptyCell(), note: NOTE_OFF_VALUE };
      rests.push({ voice, tick });
      continue;
    }
    const note = pitchToNoteValue(pitch - transpose);
    if (note === 0 || note >= NOTE_OFF_VALUE) { unnamedNotes++; continue; }
    lines[voice][row] = { ...emptyCell(), note, instrument };
    placements.push({ voice, tick, offset: at + 1, note, transpose, delta: note - word, instrument });
  }
  if (!placements.length) return null;

  // Tracks that share bytes are one block.
  const extents = new Map<number, number>();
  const queue = Array.from({ length: NUM_CHANNELS }, (_, v) => u32(b, t.subsongs + subsong * 16 + v * 4)).filter((p) => p !== NO_TRACK).map((p) => p - t.base);
  for (let start = queue.pop(); start !== undefined; start = queue.pop()) {
    if (extents.has(start)) continue;
    const { end, calls } = trackExtent(b, t, start);
    extents.set(start, end);
    queue.push(...calls);
  }
  const blocks: Array<{ start: number; end: number }> = [];
  for (const [start, end] of [...extents].sort((a, c) => a[0] - c[0])) {
    const last = blocks[blocks.length - 1];
    if (last && start < last.end) last.end = Math.max(last.end, end);
    else blocks.push({ start, end });
  }

  const patterns: Pattern[] = Array.from({ length: Math.ceil(rowCount / R) }, (_, p) => {
    const length = Math.min(R, rowCount - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: lines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => line[p * R + r] ?? emptyCell()),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: NUM_CHANNELS, originalPatternCount: blocks.length,
        originalInstrumentCount: Math.floor((t.instrumentsLimit - t.instruments) / INSTRUMENT_BYTES),
      },
    };
  });
  const trackMap = patterns.map(() => Array.from({ length: NUM_CHANNELS }, () => -1));
  const transposes = new Map<number, number>();
  const noteBytes = placements.map((pl) => {
    const row = pl.tick / rowTicks, pattern = Math.floor(row / R);
    if (trackMap[pattern][pl.voice] < 0) trackMap[pattern][pl.voice] = blocks.findIndex((x) => pl.offset >= x.start && pl.offset < x.end);
    transposes.set(row * NUM_CHANNELS + pl.voice, pl.transpose);
    return { pattern, channel: pl.voice, row: row % R, offset: pl.offset, note: pl.note, base: pl.delta };
  });
  const layout: UADEVariablePatternLayout = {
    formatId: 'mikeDavies', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: R,
    moduleSize: b.length, encoder: mikeDaviesEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.end - x.start),
    trackMap,
    blockRows: blocks.map((x) => carrierRows(b, x.start, x.end - x.start)),
    propagateSharedCells: true,
    playTranspose: (pattern, row, channel) => transposes.get((pattern * R + row) * NUM_CHANNELS + channel) ?? 0,
    noteBytes,
  };
  return { patterns, layout, placements, rests, ticks, rowTicks, loopTick, stops, unheard, unnamedNotes };
}

/**
 * The module with the grid's note edits, and a warning for every edit the export does not write (the rules of
 * MikeDaviesExporter.ts: it writes note words only). exportedEditRefusal.ts looks a cell up by the warning's place.
 */
export function applyMikeDaviesGridEdits(source: Uint8Array, edited: readonly Pattern[], subsong = 0): { data: Uint8Array; patched: number; warnings: string[] } {
  const data = new Uint8Array(source);
  const base = buildMikeDaviesGrid(source, '', subsong);
  if (!base) return { data, patched: 0, warnings: ['the module is not a Mike Davies module this grid can read'] };
  const R = MIKE_DAVIES_ROWS_PER_PATTERN;
  const t = mikeDaviesTables(source)!;
  const warnings: string[] = [];
  const wanted = new Map<number, Set<number>>();
  const placed = new Map(base.placements.map((pl) => [(pl.tick / base.rowTicks) * NUM_CHANNELS + pl.voice, pl]));
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const refuse = (why: string): void => { warnings.push(`Mike Davies voice ${v + 1}, pattern ${p}, row ${r}: ${why}; it is not written`); };
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    const pl = placed.get((p * R + r) * NUM_CHANNELS + v);
    const note = cell.note ?? 0;
    if (pl && note !== pl.note) {
      const word = note - pl.delta;
      if (note === 0 || note === NOTE_OFF_VALUE) refuse('a stored note can only be changed, not removed');
      else if (word < 1 || word > 0x7f) refuse(`note ${note} is outside the stored range`);
      // shortcut: the exporter counts in stored note values, which skip 0, so a note cannot cross C-0; count in pitches there to allow it
      else if (pitchOf(source, t, word, pl.transpose) !== (noteValueToPitch(note) ?? NaN) + pl.transpose) refuse('the player has no such note for this step');
      else wanted.set(pl.offset, (wanted.get(pl.offset) ?? new Set<number>()).add(word));
    }
    if (!cellFieldsEqual(pl ? { ...cell, note: was.note } : cell, was)) {
      refuse(pl ? 'only the note of this cell can change' : was.note === NOTE_OFF_VALUE ? 'the song rests here with a silent instrument' : 'the module has no note stored for this');
    }
  })));
  let patched = 0;
  for (const [offset, words] of wanted) {
    if (words.size === 1) { data[offset] = [...words][0]; patched++; }
    else warnings.push(`note word ${offset - 1}: cells that play it were edited to different values; not written`);
  }
  return { data, patched, warnings };
}

export interface MdSample { pcm: Uint8Array; volume: number; loopStart: number; loopEnd: number }

/**
 * The samples of the module by instrument number, as md_instrument_pcm in mikedavies.c reads them: six longs per
 * instrument (sample address, length in words, period, volume, transpose, loop offset). A loop runs from its offset to
 * the end of the sample; offset 0 plays once.
 */
export function mikeDaviesSamples(b: Uint8Array, t: MdTables): Map<number, MdSample> {
  const samples = new Map<number, MdSample>();
  for (let at = t.instruments, id = 1; at < t.instrumentsLimit && at + INSTRUMENT_BYTES <= b.length; at += INSTRUMENT_BYTES, id++) {
    const start = Math.floor((u32(b, at) - t.base) / 2) * 2; // Paula ignores bit 0 of the address
    const bytes = 2 * u16(b, at + 6);
    if (start < 0 || bytes === 0 || start + bytes > b.length) continue;
    const loop = s16(b, at + 22);
    const loops = loop > 0 && loop + 2 < bytes;
    samples.set(id, {
      pcm: b.slice(start, start + bytes), volume: Math.min(64, u16(b, at + 14)),
      loopStart: loops ? loop : 0, loopEnd: loops ? bytes : 0,
    });
  }
  return samples;
}
