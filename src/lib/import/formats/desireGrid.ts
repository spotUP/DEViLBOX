/**
 * desireGrid.ts - the Desire grid, read from the module's four voice tracks as its replayer reads them.
 *
 * Source of truth: third-party/nuade/players/desire (dsr_module.c dsr_module_locate for the tables, dsr_driver.c run_sequencer
 * for the tracks); the bytes are described in thoughts/spot/2026-11-18-desire-format-spec.md.
 *  - A byte below 0x80 is a rest (0) or a note and lasts `speed` ticks; 0x80 and up are commands that run on the tick of the
 *    note or rest behind them. One row is the greatest common step of the four voices' note and rest times.
 *  - Endless loops (0x81 0 .. 0x82), 0x83 and 0x8C are followed until all voices are back where they were on one earlier tick;
 *    a fade (0x8E) ends the song where the player's fade counter does.
 *  - The cell holds the note of the period the replayer looks up for the byte, with the transposes in force (0x84 and the
 *    instrument's own); `transpose` in the layout's noteBytes is what they and the period table add to the byte.
 *  - A rest with a release (0x89) shows as a note off. A plain rest lets the note sound on: an empty row.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { DSR_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';

export const DESIRE_ROWS_PER_PATTERN = 64;
/** Tune 0 is entry 1 of the song lists, the player's own number for it (Desire_v1.asm SubSongRange starts at 1). */
export const DESIRE_FIRST_TUNE = 1;
/** The voices read their first note on the second player interrupt; the first one sets them up. */
export const DESIRE_FIRST_TICK = 1;

const FADE = 0x8e;
const FADE_START = 0xf000;
const VOICES = 4;
const RECORD = 16;
const PERIODS = 96;
const PITCH_BIAS = 16;
const ANY = -1;
const MAX_TICKS = 60000; // 20 minutes
const MAX_COMMANDS = 4096; // of one voice on one tick (COMMAND_GUARD)
/** Operand bytes of the commands 0x80..0x8F; the commands from 0x90 have none. */
const OPERANDS = [1, 1, 0, 0, 1, 5, 1, 2, 1, 0, 1, 1, 1, 0, 0, 2];

const u8 = (b: Uint8Array, o: number): number => b[o] ?? 0;
const u16 = (b: Uint8Array, o: number): number => (u8(b, o) << 8) | u8(b, o + 1);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const s8 = (v: number): number => (v << 24) >> 24;

export interface DesireTables {
  songLists: number; orders: number; periods: number; transposes: number;
  /** Per voice: its first entry in the song lists and its pitch base. */
  orderBase: number[]; pitchBase: number[];
  songs: number;
  /** Entries of the instrument tables. */
  samples: number;
  /** An instrument's PCM: start = (offset word << shift) + skip bytes, length = length word - trim, in words. */
  sampleLengths: number; sampleOffsets: number; sampleShift: number; sampleSkip: number; lengthTrim: number;
  /** What one volume write takes off the fade. */
  fadeStep: number;
}

/** The tables the replayer's code addresses, found as dsr_module_locate finds them; null for another replayer. */
export function locateDesire(b: Uint8Array): DesireTables | null {
  let entry = 72;
  while (entry < 472 && u16(b, entry) !== 0x49fa) entry += 2;
  if (entry >= 472) return null;
  const target = (at: number): number => at + 2 + s16(b, at + 2);
  const end = Math.min(target(entry), b.length);
  const codeAt = (...words: number[]): number => {
    for (let at = entry; at + 2 * words.length <= end; at += 2) if (words.every((w, i) => w === ANY || u16(b, at + 2 * i) === w)) return at;
    return -1;
  };
  const find = (...words: number[]): number => {
    const at = codeAt(...words);
    return at < 0 ? -1 : target(at);
  };
  // the fourth voice's set-up behind the first three (14 bytes each): with a sound effect the module has a fifth record
  const records = u16(b, entry + 16 + 3 * 14 + 4) === 0x317c ? 5 : 4;
  const field = (group: number, place: number): number => group * RECORD * records + place;
  const songLists = find(0x47fa, ANY, 0x1233, 0x2000);
  const orders = find(0x47fa, ANY, 0x3173, 0x1000, field(0, 0xe));
  const periods = find(0x47fa, ANY, 0x3233, 0x1000);
  const transposes = find(0x47fa, ANY, 0x1173, 0x1000, field(3, 8));
  const direct = find(0x47fa, ANY, 0x3373, 0x1000, 0x00a4);
  const lengths = direct >= 0 ? direct : find(0x47fa, ANY, 0x3633, 0x1000, 0x0443);
  const offsetCode = codeAt(0x47fa, ANY, 0x3433, 0x1000, 0x47fa);
  const offsets = offsetCode < 0 ? -1 : target(offsetCode);
  if (Math.min(songLists, orders, periods, transposes, lengths, offsets) < 0) return null;
  // asl.l #n,d2 (0 stands for 8), add.l a3,d2 and in some replayers addi.l #skip,d2 (dsr_module.c parse_sample_start)
  const sampleShift = (u16(b, offsetCode + 12) >> 9) & 7 || 8;
  const sampleSkip = u16(b, offsetCode + 16) === 0x0682 ? u16(b, offsetCode + 20) : 0;
  const lengthTrim = direct >= 0 ? 0 : u16(b, codeAt(0x47fa, ANY, 0x3633, 0x1000, 0x0443) + 10);
  let fadeStep = 0;
  for (let at = entry; at + 6 <= end && !fadeStep; at += 2) if (u16(b, at) === 0x046c && u16(b, at + 4) === 2) fadeStep = u16(b, at + 2);
  let songs = 0;
  for (let at = songLists + 1; at < b.length && b[at] !== 0; at++) { songs++; if (b[at] === b[at + 1]) break; }
  const voices = Array.from({ length: VOICES }, (_, v) => v * RECORD);
  return {
    songLists, orders, periods, transposes, songs: Math.min(songs, 63), samples: Math.abs(lengths - offsets) >> 1, fadeStep,
    sampleLengths: lengths, sampleOffsets: offsets, sampleShift, sampleSkip, lengthTrim,
    orderBase: voices.map((at) => u16(b, at + field(3, 0xe))), pitchBase: voices.map((at) => s16(b, at + field(0, 2))),
  };
}

/** The period of a pitch sum (pitch_to_period). */
export function desirePeriod(b: Uint8Array, t: DesireTables, sum: number): number {
  const octave = Math.floor((sum & 0xffff) / PERIODS);
  return ((u16(b, t.periods + 2 * ((sum & 0xffff) % PERIODS)) >> octave) & 0xffff) >> 1;
}

/** The grid note of a note byte (without the slide, pitch offset and modulation the voice adds while it sounds). */
const gridNoteOf = (b: Uint8Array, t: DesireTables, voice: number, note: number, transpose: number): number =>
  periodToGridNote(desirePeriod(b, t, ((note + transpose) & 0xff) * 8 + t.pitchBase[voice] + PITCH_BIAS));

export interface DesireEvent {
  tick: number;
  /** File offset of the note or rest byte, and the byte. */
  off: number; note: number;
  /** Ticks to the voice's next note or rest. */
  ticks: number;
  /** The instrument in force (0-based, -1 none yet) and where its number is stored. */
  inst: number; instOff: number;
  transpose: number;
  /** File offsets of the commands run on this tick, in order. */
  commands: number[];
}

export interface DesireVoice {
  events: DesireEvent[];
  /** The tick the voice comes back to and the tick it does so; loopTo = -1: it stops there. */
  loopTo: number; end: number;
}

/** One voice as run_sequencer steps it, until it stops or is in a state it was in before (`until`: play on to that tick). */
export function walkDesireVoice(b: Uint8Array, t: DesireTables, voice: number, song: number, until = 0): DesireVoice {
  const order = (index: number): number => u16(b, t.orders + index);
  const listed = (index: number): number => u8(b, t.songLists + t.orderBase[voice] + index);
  const start = (index: number): void => { pos = order(index * 2); orderPos = index * 2 + 2; };
  let pos = 0, orderPos = 0, transpose = 0, inst = -1, instOff = -1, tick = DESIRE_FIRST_TICK;
  // the records hold the values a track that names no speed or loop starts with
  let speed = u8(b, voice * RECORD + 9), loopCount = u8(b, voice * RECORD + 0xb), loopPos = u16(b, voice * RECORD + 0xc);
  start(listed(song));
  const events: DesireEvent[] = [];
  const seen = new Map<string, number>();
  let loopTo = -1, end = -1;
  while (tick < MAX_TICKS) {
    if (end < 0) {
      const key = [pos, orderPos, speed, loopCount, loopPos, transpose, inst].join();
      const before = seen.get(key);
      if (before !== undefined) { loopTo = before; end = tick; } else seen.set(key, tick);
    }
    if (end >= 0 && tick >= until) return { events, loopTo, end };
    const commands: number[] = [];
    let stopped = false, silent = false, fade = 0, n = 0;
    for (; n < MAX_COMMANDS && u8(b, pos) >= 0x80; n++) {
      const at = pos++, cmd = b[at], arg = u8(b, pos);
      commands.push(at);
      if (cmd >= 0xd0) { silent = true; break; } // ends the tick's sequencer without a note
      if (cmd >= 0x90) continue;
      pos += OPERANDS[cmd - 0x80];
      if (cmd === 0x80) speed = arg;
      else if (cmd === 0x81) { loopCount = arg; loopPos = pos; }
      else if (cmd === 0x82) { if (loopCount === 0 || --loopCount > 0) pos = loopPos; }
      else if (cmd === 0x83) { pos = order(orderPos); orderPos += 2; }
      else if (cmd === 0x84) transpose = s8(arg);
      else if (cmd === 0x88) { inst = arg; instOff = at + 1; }
      else if (cmd === 0x8c) start(arg & 0x40 ? listed(arg & 0x3f) : arg);
      else if (cmd === 0x8d) stopped = true;
      else if (cmd === FADE) fade = 1; // the voice's next tick starts the fade and does not count
    }
    if (n === MAX_COMMANDS) return { events, loopTo: -1, end: tick };
    // the counter is a byte that is lowered before it is tested: 0 lasts 256 ticks
    const ticks = silent ? 256 : speed || 256;
    if (!silent) {
      events.push({ tick, off: pos, note: u8(b, pos), ticks, inst, instOff, commands, transpose: transpose + (inst >= 0 ? s8(u8(b, t.transposes + inst)) : 0) });
      pos++;
    }
    if (stopped) return { events, loopTo: -1, end: tick + 1 };
    tick += ticks + fade;
  }
  return { events, loopTo, end: end < 0 ? tick : end };
}

interface DesireSongWalk {
  voices: DesireVoice[];
  /** The tick after the last one of the grid, and the tick the song goes back to there (-1: it stops). */
  end: number; loopTo: number;
  /** False when the voices' loops only meet again after MAX_TICKS: the grid then ends with the voice that takes longest. */
  repeats: boolean;
}

/** The four voices of a song until all of them are back where they were on one earlier tick, or the song fades out or stops. */
function walkDesireSong(b: Uint8Array, t: DesireTables, song: number): DesireSongWalk {
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const first = Array.from({ length: VOICES }, (_, v) => walkDesireVoice(b, t, v, song));
  const upTo = (until: number): DesireVoice[] => first.map((v, i) => (v.loopTo < 0 || v.end >= until ? v : { ...v, events: walkDesireVoice(b, t, i, song, until).events }));
  const fades = first.flatMap((v) => v.events.filter((e) => e.commands.some((at) => b[at] === FADE)).map((e) => e.tick));
  if (fades.length && t.fadeStep) {
    const voices = upTo(Math.min(MAX_TICKS, Math.max(...fades) + 2 * Math.ceil(FADE_START / t.fadeStep)));
    const faded = fadeEnd(b, t, voices);
    if (faded) {
      const heard = voices.map((v, i) => ({ ...v, events: v.events.filter((e) => e.tick < faded.tick || (e.tick === faded.tick && i < faded.voice)) }));
      return { voices: heard, end: faded.tick + 1, loopTo: -1, repeats: true };
    }
  }
  const looping = first.filter((v) => v.loopTo >= 0);
  const longest = first.reduce((a, v) => (v.end > a.end ? v : a));
  if (looping.length) {
    const loopTo = Math.max(...looping.map((v) => v.loopTo), ...first.filter((v) => v.loopTo < 0).map((v) => v.end));
    const end = loopTo + looping.reduce((n, v) => (n / gcd(n, v.end - v.loopTo)) * (v.end - v.loopTo), 1);
    if (end <= MAX_TICKS) return { voices: upTo(end), end, loopTo, repeats: true };
  }
  return { voices: upTo(longest.end), end: longest.end, loopTo: longest.loopTo, repeats: looping.length === 0 };
}

/** The tick, and the voice, whose volume write ends a fade (write_volume): each write of a running voice takes one step. */
function fadeEnd(b: Uint8Array, t: DesireTables, voices: DesireVoice[]): { tick: number; voice: number } | null {
  const reads = voices.map((v) => new Map(v.events.map((e) => [e.tick, e])));
  const fades = reads.map((m) => new Set([...m.values()].filter((e) => e.commands.some((at) => b[at] === FADE)).map((e) => e.tick + 1)));
  const last = Math.max(...voices.flatMap((v) => v.events.map((e) => e.tick)));
  let fade = 0;
  for (let tick = DESIRE_FIRST_TICK; tick <= last; tick++) for (let v = 0; v < VOICES; v++) {
    if (fades[v].has(tick)) { fade = FADE_START; continue; }
    if (!fade || reads[v].has(tick) || (voices[v].loopTo < 0 && tick >= voices[v].end)) continue;
    fade = (fade - t.fadeStep) & 0xffff;
    if (!fade) return { tick, voice: v };
  }
  return null;
}

export interface DesirePlacement extends DesireEvent {
  voice: number;
  /** The grid row of the whole song. */
  row: number;
  /** The grid note: 0 a rest, note off a rest with a release. */
  gridNote: number;
  /** Semitones from the note byte to the grid note. */
  shift: number;
}
export interface DesireEffect { voice: number; row: number; slot: number; effTyp: number; value: number; offset: number }

export interface DesireGrid {
  tables: DesireTables;
  patterns: Pattern[];
  placements: DesirePlacement[];
  effects: DesireEffect[];
  ticksPerRow: number;
  rows: number;
  /** The row the song goes back to; -1: it stops. */
  loopRow: number;
  repeats: boolean;
}

/** The commands a cell shows, by the byte that holds their value: all but the timing, the transpose, the envelope and the instrument. */
const COMMAND_EFFECT: Record<number, number> = { 0x86: DSR_FX.slideSpeed, 0x8a: DSR_FX.pitchOffset, 0x8b: DSR_FX.volume };
const RELEASE = 0x89;
/** A command the replayer reads and ignores (DsrNibbleCommand_ArpeggioTable): what a removed release becomes in place. */
const NO_COMMAND = 0xb0;

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** The first tune with a note, as the player skips the silent ones; 0 when none has. */
export function desireFirstAudible(b: Uint8Array, t: DesireTables): number {
  for (let tune = 0; tune < t.songs; tune++) if (desireTuneAudible(b, t, tune)) return tune;
  return 0;
}
export const desireTuneAudible = (b: Uint8Array, t: DesireTables, tune: number): boolean =>
  tune < t.songs && [0, 1, 2, 3].some((v) => walkDesireVoice(b, t, v, tune + DESIRE_FIRST_TUNE).events.some((e) => e.note > 0));

/** The instruments (0-based) the tunes of the module play a note with. */
export function desirePlayedInstruments(b: Uint8Array, t: DesireTables): Set<number> {
  const played = new Set<number>();
  for (let tune = 0; tune < t.songs; tune++) for (let v = 0; v < VOICES; v++) {
    for (const e of walkDesireVoice(b, t, v, tune + DESIRE_FIRST_TUNE).events) if (e.note && e.inst >= 0) played.add(e.inst);
  }
  return played;
}

/** Build the grid of tune `subsong` (0-based); null when the module has no such tune or its tables are not found. */
export function buildDesireGrid(b: Uint8Array, sourceFile: string, subsong: number): DesireGrid | null {
  const tables = locateDesire(b);
  if (!tables || subsong < 0 || subsong >= tables.songs) return null;
  const { voices, end, loopTo, repeats } = walkDesireSong(b, tables, subsong + DESIRE_FIRST_TUNE);
  const R = DESIRE_ROWS_PER_PATTERN;
  const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
  const ticksPerRow = voices.flatMap((v) => v.events).reduce((g, e) => gcd(g, e.ticks), 0) || 1;
  // The tick of a fade puts its voice a tick behind the others, inside the row.
  const rowOf = (tick: number): number => Math.floor((tick - DESIRE_FIRST_TICK) / ticksPerRow);
  const rows = Math.max(1, Math.ceil((end - DESIRE_FIRST_TICK) / ticksPerRow));

  const placements: DesirePlacement[] = [];
  const effects: DesireEffect[] = [];
  const cells: TrackerCell[][] = voices.map((v, voice) => {
    const line = Array.from({ length: rows }, emptyCell);
    for (const e of v.events) {
      const row = rowOf(e.tick);
      if (row >= rows) continue;
      const released = e.commands.some((at) => b[at] === RELEASE);
      const gridNote = e.note ? gridNoteOf(b, tables, voice, e.note, e.transpose) : released ? NOTE_OFF_VALUE : 0;
      const cell = line[row];
      cell.note = gridNote;
      cell.instrument = e.note && e.inst >= 0 ? e.inst + 1 : 0;
      placements.push({ ...e, voice, row, gridNote, shift: gridNoteOf(b, tables, voice, 48 - e.transpose, e.transpose) - 48 + e.transpose });
      let slot = 0;
      for (const at of e.commands) {
        const nibble = (b[at] & 0xf0) === 0x90;
        const effTyp = nibble ? DSR_FX.modulationTable : COMMAND_EFFECT[b[at]];
        if (!effTyp || slot >= EFFECT_SLOTS.length) continue;
        const value = nibble ? b[at] & 0xf : u8(b, at + 1);
        cell[EFFECT_SLOTS[slot][0]] = effTyp;
        cell[EFFECT_SLOTS[slot][1]] = value;
        effects.push({ voice, row, slot: slot++, effTyp, value, offset: nibble ? at : at + 1 });
      }
    }
    return line;
  });

  const count = Math.ceil(rows / R);
  const patterns: Pattern[] = Array.from({ length: count }, (_, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: Math.min(R, rows - p * R),
    channels: cells.map((line, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null, rows: line.slice(p * R, (p + 1) * R),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
      originalChannelCount: VOICES, originalPatternCount: count, originalInstrumentCount: tables.samples,
    },
  }));
  return { tables, patterns, placements, effects, ticksPerRow, rows, loopRow: loopTo < 0 ? -1 : rowOf(loopTo), repeats };
}

export interface DesireEditResult { data: Uint8Array; patched: number; warnings: string[] }

/** The module with the grid's edits written into the bytes the cells were read from. What a track has no byte for is a warning. */
export function applyDesireGridEdits(source: Uint8Array, edited: readonly Pattern[], subsong = 0): DesireEditResult {
  const base = buildDesireGrid(source, '', subsong);
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module has no such Desire tune'] };
  const { tables: t } = base;
  const R = DESIRE_ROWS_PER_PATTERN;
  const wanted = new Map<number, Set<number>>();
  const want = (offset: number, byte: number): void => { wanted.set(offset, (wanted.get(offset) ?? new Set<number>()).add(byte)); };
  // The form exportedEditRefusal.ts looks a cell up by.
  const whereOf = (voice: number, row: number): string => `Desire voice ${voice + 1}, pattern ${Math.floor(row / R)}, row ${row % R}`;
  const cellAt = (voice: number, row: number): TrackerCell | undefined => edited[Math.floor(row / R)]?.channels[voice]?.rows[row % R];
  const byteOf = (voice: number, note: number, transpose: number): number => {
    for (let byte = 1; byte < 0x80; byte++) if (gridNoteOf(source, t, voice, byte, transpose) === note) return byte;
    return -1;
  };
  const instrumentTranspose = (inst: number): number => s8(u8(source, t.transposes + inst));

  const placed = new Set<string>();
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.row}`);
    const cell = cellAt(pl.voice, pl.row);
    if (!cell) continue;
    const refuse = (why: string): void => { warnings.push(`${whereOf(pl.voice, pl.row)}: ${why}; it is not written`); };
    const instrument = cell.instrument ?? 0, shown = pl.note && pl.inst >= 0 ? pl.inst + 1 : 0;
    if (cell.note !== pl.gridNote) {
      const releases = pl.commands.filter((at) => source[at] === RELEASE);
      if (cell.note === NOTE_OFF_VALUE) {
        if (releases.length) want(pl.off, 0);
        else refuse('the track has no release command here, and a new one would move the bytes behind it');
      } else if (!cell.note) {
        want(pl.off, 0);
        for (const at of releases) want(at, NO_COMMAND);
      } else {
        const byte = byteOf(pl.voice, cell.note, pl.transpose);
        if (byte < 0) refuse('the player cannot play this note under the transpose in force');
        else if (!pl.note && instrument && instrument !== pl.inst + 1) refuse(`${pl.inst < 0 ? 'no instrument is set on this track yet' : `instrument ${pl.inst + 1} is in force on this row`}, and a note cannot bring its own`);
        else want(pl.off, byte);
      }
    }
    if (!pl.note && !cell.note && instrument) refuse('a rest has no instrument');
    if (pl.note && cell.note && cell.note !== NOTE_OFF_VALUE && instrument !== shown) {
      if (pl.instOff < 0 || instrument < 1) refuse('the instrument in force cannot be removed');
      else if (instrument > t.samples) refuse(`the module has ${t.samples} instruments`);
      else if (instrumentTranspose(instrument - 1) !== instrumentTranspose(pl.inst)) refuse(`instrument ${instrument} is tuned to another note than instrument ${shown}: every note it is in force for would move`);
      else want(pl.instOff, instrument - 1);
    }
  }
  const slots = new Map<string, number[]>();
  for (const fx of base.effects) {
    const key = `${fx.voice}:${fx.row}`;
    slots.set(key, [...(slots.get(key) ?? []), fx.slot]);
    const cell = cellAt(fx.voice, fx.row);
    if (!cell) continue;
    const [typKey, valKey] = EFFECT_SLOTS[fx.slot];
    const value = cell[valKey] ?? 0;
    const refuse = (why: string): void => { warnings.push(`${whereOf(fx.voice, fx.row)}: ${why}; it is not written`); };
    if (cell[typKey] !== fx.effTyp) refuse(`the command in effect column ${fx.slot + 1} cannot be changed or removed`);
    else if (value === fx.value) continue;
    else if (fx.effTyp !== DSR_FX.modulationTable) want(fx.offset, value & 0xff);
    else if (value > 0xf) refuse('the modulation tables are numbered 0 to F');
    else want(fx.offset, 0x90 | value);
  }
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size > 1) { warnings.push(`track byte ${offset}: cells that play it were edited to different values; not written`); continue; }
    [out[offset]] = bytes;
    patched++;
  }
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const key = `${v}:${p * R + r}`;
    const a: TrackerCell = { ...cell }, was: TrackerCell = { ...(base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell()) };
    if (placed.has(key)) { a.note = was.note = 0; a.instrument = was.instrument = 0; }
    for (const slot of slots.get(key) ?? []) for (const k of EFFECT_SLOTS[slot]) { a[k] = 0; was[k] = 0; }
    if (!cellFieldsEqual(a, was)) warnings.push(`${whereOf(v, p * R + r)}: the module has no note or command stored for this; it is not written`);
  })));
  return { data: out, patched, warnings };
}
