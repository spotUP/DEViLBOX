/**
 * jesperOlsenOldGrid.ts - the Jesper Olsen "Format 0" song of Guldkornsexpressen (game music): a module that carries
 * its own, older replay routine. nuade calls that routine A2; the walk below reads the song as
 * third-party/nuade/players/jesperolsen/jo_a.c does (track_commands_a2, read_row, fetch), and the tables are known by
 * place, so only this exact routine is taken (the same hash nuade checks).
 *
 * The player counts ticks down from the tempo; a grid row is one tempo step. A voice reads a stored row when the
 * length of the row before it has run out. A stored row is words, each known by its value:
 * $7001+ rest; $6000+ sample; $4001+ / $3001+ length ($4xxx: the NEXT row does not restart its sample); $20xx
 * effect flags + portamento, slide speed; $10xx pitch flags; $01xx volume; then the note.
 */
import type { TrackerCell } from '@/types';
import { JO_FX, JO_OLD_FX } from './jesperOlsenEffectGlyphs';
import {
  joEffectEdit, joEffectsOf, joEmptyCell, joIndexOf, joInstrumentRefusal, joNoteRefusal, joSetEffects, joTypedNote,
  JO_NOTE_CUT, type JoEdit, type JoEffect, type JoStoredEffect,
} from './jesperOlsenCells';

const HASHED_BYTES = 0x878;
const SIGNATURE = 0xb3030e37;
const PERIODS = 0x878;
const SAMPLES = 0x938;
const SAMPLE_SIZE = 0x14;
const SONGS = 0x1422;
const SONG_SIZE = 0x10;
const PATTERNS = 0x191c;
const SAMPLE_WORD = 0x6000;
const TRACK_END = 0x7fff;
const TRACK_JUMP = 0x7ffe;
const MAX_STEPS = 60000;
/** The sample records end where the routine's silent sample begins. */
export const JO_OLD_SAMPLE_COUNT = (0x1158 - SAMPLES) / SAMPLE_SIZE;

const u16 = (b: Uint8Array, o: number) => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
const s8 = (v: number) => (v << 24) >> 24;

/** Whether the module carries the A2 routine, byte for byte. */
export function isJoOldSong(b: Uint8Array): boolean {
  if (b.length <= PATTERNS) return false;
  let h = 0x811c9dc5;
  for (let i = 0; i < HASHED_BYTES; i++) h = Math.imul(h ^ b[i], 0x01000193);
  return h >>> 0 === SIGNATURE;
}

/** The song table runs up to the first track. */
export function joOldSubsongCount(b: Uint8Array): number {
  return Math.floor((u16(b, SONGS) - SONGS) / SONG_SIZE);
}

export interface JoOldRow {
  channel: number;
  /** Tempo step the row was read on. */
  step: number;
  /** File offset of the note word; of the rest word for a rest. */
  noteAt: number;
  rest: boolean;
  /** Stored note byte: bit 7 = not transposed. */
  note: number;
  /** Offset and value of the sample word, when the row has one. */
  sampleAt: number;
  sampleWord: number;
  /** Offset of the high byte of the one length word; -1 for none or two. */
  lengthAt: number;
  lengthHigh: number;
  effects: JoStoredEffect[];
  /** Voice and song transpose, and the note offset of the sample playing here. */
  transpose: number;
  sampleOffset: number;
  /** For the tick-by-tick proof against the player: state after the row was read. */
  after: { trackPosition: number; patternPosition: number; sampleEntry: number; reload: number };
}

export interface JoOldGrid {
  /** Ticks per grid row. */
  speed: number;
  /** Tick (0 = first play call) of grid row 0. */
  firstTick: number;
  steps: number;
  reads: Array<Array<JoOldRow | undefined>>;
  /** Grid row the song goes on from, or null when it ends. */
  loopStep: number | null;
}

interface Voice { track: number; pattern: number; counter: number; entry: number; reload: number; transpose: number; active: boolean; done: boolean; stepAt: Map<number, number>; loop: number | null }

export function buildJoOldGrid(b: Uint8Array, subsong: number): JoOldGrid {
  const song = SONGS + subsong * SONG_SIZE;
  const speed = (b[song + 8] & 0x0f) + 1;
  const grid: JoOldGrid = { speed, firstTick: speed - 1, steps: 0, reads: [], loopStep: null };
  // Master bit 7: the record sets tempo and volume only and starts no voice.
  if (b[song + 0xa] & 0x80) return grid;
  let songTranspose = 0;
  const voices = [0, 1, 2, 3].map((v): Voice => ({
    track: u16(b, song + 2 * v), pattern: 0, counter: 1, entry: SAMPLE_WORD, reload: 0, transpose: 0,
    active: ((b[song + 9] >> v) & 1) === 1, done: ((b[song + 9] >> v) & 1) === 0, stepAt: new Map(), loop: null,
  }));

  const fetch = (v: Voice, channel: number, step: number): JoOldRow | undefined => {
    if (u16(b, v.track) === TRACK_END) { v.active = false; v.done = true; return undefined; }
    if (u16(b, v.track) === TRACK_JUMP) { v.track = u16(b, v.track + 2); v.done = true; v.loop ??= v.stepAt.get(v.track) ?? 0; }
    if (v.pattern === 0 && !v.stepAt.has(v.track)) v.stepAt.set(v.track, step);
    const effects: JoStoredEffect[] = [];
    let at = v.track;
    if (b[at] === 0xfe) { songTranspose = b[at + 1]; effects.push({ fx: JO_OLD_FX.songTranspose, at: at + 1, value: b[at + 1] }); at += 2; }
    if (b[at] === 0xfd) { v.transpose = b[at + 1]; effects.push({ fx: JO_FX.transpose, at: at + 1, value: b[at + 1] }); at += 2; }
    if (b[at] === 0xfc) { effects.push({ fx: JO_OLD_FX.master, at: at + 1, value: b[at + 1] }); at += 2; }
    if (b[at] === 0xfb) throw new Error('Jesper Olsen: the track changes the tempo; no song to check the grid against');
    v.track = at;
    const rowAt = PATTERNS + u16(b, at) + v.pattern;
    const row = readRow(b, v, rowAt, channel, step, effects, songTranspose);
    const end = row.noteAt + 2;
    v.counter = (row.rest ? u16(b, row.noteAt) : v.reload) & 0xfff;
    v.pattern += end - rowAt;
    if (b[end + 1] === 0x7f) { v.pattern = 0; v.track += 2; }
    row.after = { trackPosition: v.track, patternPosition: v.pattern, sampleEntry: v.entry, reload: v.reload };
    return row;
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    // Kept only when the song is not over yet: the step on which the last voice ends or starts over is not a row.
    const reads = voices.map((v, channel) => (v.active && --v.counter === 0 ? fetch(v, channel, step) : undefined));
    if (voices.every((v) => v.done)) break;
    grid.reads.push(reads);
  }
  grid.steps = grid.reads.length;
  grid.loopStep = voices.find((v) => v.loop !== null)?.loop ?? null;
  return grid;
}

function readRow(b: Uint8Array, v: Voice, rowAt: number, channel: number, step: number, effects: JoStoredEffect[], songTranspose: number): JoOldRow {
  const row: JoOldRow = {
    channel, step, noteAt: rowAt, rest: true, note: 0, sampleAt: -1, sampleWord: 0, lengthAt: -1, lengthHigh: 0, effects,
    transpose: 0, sampleOffset: 0, after: { trackPosition: 0, patternPosition: 0, sampleEntry: 0, reload: 0 },
  };
  let at = rowAt;
  if (u16(b, at) >= 0x7001) return row;
  row.rest = false;
  if (u16(b, at) >= SAMPLE_WORD) { row.sampleAt = at; row.sampleWord = v.entry = u16(b, at); at += 2; }
  let lengths = 0;
  for (const least of [0x4001, 0x3001]) {
    if (u16(b, at) < least) continue;
    v.reload = u16(b, at);
    row.lengthAt = at; row.lengthHigh = b[at];
    lengths++;
    at += 2;
  }
  if (lengths > 1) row.lengthAt = -1;
  const add = (fx: number, offset: number) => effects.push({ fx, at: offset, value: b[offset] });
  if (u16(b, at) >= 0x2000) {
    add(JO_OLD_FX.flags, at); add(JO_OLD_FX.portamento, at + 1); add(JO_OLD_FX.slideHigh, at + 2); add(JO_OLD_FX.slideLow, at + 3);
    // The word is known by its value: outside $20-$2F it would be another command.
    at += 4;
  }
  if (u16(b, at) >= 0x1000) { add(JO_OLD_FX.pitchFlags, at + 1); at += 2; }
  if (b[at] === 1) { add(JO_FX.voiceVolume, at + 1); at += 2; }
  row.noteAt = at;
  row.note = b[at + 1];
  row.transpose = s8((v.transpose + songTranspose) & 0xff);
  row.sampleOffset = s8(b[SAMPLES + v.entry - SAMPLE_WORD + 0x11] ?? 0);
  return row;
}

const isFixed = (row: JoOldRow) => (row.note & 0x80) !== 0;
const isHeld = (row: JoOldRow) => row.lengthHigh >= 0x40;
/** What the player adds to the typed note. */
export const joOldTranspose = (row: JoOldRow) => (row.rest ? 0 : (isFixed(row) ? 0 : row.transpose) + row.sampleOffset);
const instrumentOf = (row: JoOldRow) => (row.sampleAt < 0 ? 0 : (row.sampleWord - SAMPLE_WORD) / SAMPLE_SIZE + 1);

export function joOldCell(row: JoOldRow | undefined, b: Uint8Array): TrackerCell {
  const cell = joEmptyCell();
  if (!row) return cell;
  const effects: JoEffect[] = row.effects.map((e) => [e.fx, e.value]);
  if (row.rest) cell.note = JO_NOTE_CUT;
  else {
    cell.instrument = instrumentOf(row);
    cell.note = joTypedNote(row.note & 0x7f);
    cell.period = u16(b, PERIODS + 2 * ((row.note + joOldTranspose(row)) & 0x7f));
    if (!cell.note) effects.push([JO_FX.rawNote, row.note & 0x7f]);
    if (isHeld(row)) effects.push([JO_OLD_FX.held, 0]);
    if (isFixed(row)) effects.push([JO_OLD_FX.fixed, 0]);
  }
  joSetEffects(cell, effects);
  return cell;
}

export function joOldEdit(row: JoOldRow, cell: TrackerCell, others: JoOldRow[], playable: (instrument: number) => boolean): JoEdit {
  const no = (refusal: string): JoEdit => ({ patches: [], refusal });
  const shown = joEffectsOf(cell);
  const special = new Set<number>([JO_FX.rawNote, JO_OLD_FX.held, JO_OLD_FX.fixed]);
  const fx = joEffectEdit(row.effects, shown.filter(([t]) => !special.has(t)));
  if (fx.refusal) return fx;
  if (row.rest) {
    if (cell.note !== JO_NOTE_CUT) return no('a rest is stored as one word with its length; it has no room for a note');
    if (cell.instrument || shown.some(([t]) => special.has(t))) return no('a rest stores no instrument and no effect');
    return fx;
  }
  const patches = [...fx.patches];
  const flags = shown.find(([t]) => t === JO_OLD_FX.flags)?.[1];
  if (flags !== undefined && (flags < 0x20 || flags > 0x2f)) return no('the effect flags are 20 to 2F; another first digit is another command');

  const raw = shown.find(([t]) => t === JO_FX.rawNote)?.[1];
  const wasRaw = joTypedNote(row.note & 0x7f) === 0;
  if (raw !== undefined && !wasRaw) return no('type the note in the note column');
  if (cell.note === JO_NOTE_CUT || cell.note === 97) return no('a note row cannot become a rest: the rest word holds its own length');
  const index = joIndexOf(cell.note) ?? (raw !== undefined ? raw : null);
  if (index === null) return no('a stored row always has a note; it can be changed, not removed');
  if (index < 0 || index > 0x7f) return no('the player has no pitch for this note');
  const fixed = shown.some(([t]) => t === JO_OLD_FX.fixed);
  const note = index | (fixed ? 0x80 : 0);
  if (note !== row.note) {
    const why = joNoteRefusal(index, [row, ...others].map((r) => (fixed ? 0 : r.transpose) + r.sampleOffset));
    if (why) return no(why);
    patches.push([row.noteAt + 1, note]);
  }

  const held = shown.some(([t]) => t === JO_OLD_FX.held);
  if (held !== isHeld(row)) {
    if (row.lengthAt < 0 || (row.lengthHigh & 0xe0) !== (held ? 0x20 : 0x40)) return no('this row stores no length of its own, so it cannot hold its sample into the next row');
    patches.push([row.lengthAt, held ? row.lengthHigh + 0x10 : row.lengthHigh - 0x10]);
  }

  const why = joInstrumentRefusal(cell.instrument, instrumentOf(row), playable);
  if (why) return no(why);
  if (cell.instrument !== instrumentOf(row)) {
    const word = SAMPLE_WORD + (cell.instrument - 1) * SAMPLE_SIZE;
    if (word >> 8 !== row.sampleWord >> 8) patches.push([row.sampleAt, word >> 8]);
    if ((word & 0xff) !== (row.sampleWord & 0xff)) patches.push([row.sampleAt + 1, word & 0xff]);
  }
  return { patches, refusal: null };
}

export function joOldBytes(row: JoOldRow): number[] {
  const out = row.effects.map((e) => e.at);
  if (row.rest) return out;
  out.push(row.noteAt + 1);
  if (row.sampleAt >= 0) out.push(row.sampleAt, row.sampleAt + 1);
  if (row.lengthAt >= 0) out.push(row.lengthAt);
  return out;
}

export function joOldWithBytes(row: JoOldRow, bytes: ReadonlyMap<number, number>): JoOldRow {
  return {
    ...row,
    note: bytes.get(row.noteAt + 1) ?? row.note,
    sampleWord: ((bytes.get(row.sampleAt) ?? row.sampleWord >> 8) << 8) | (bytes.get(row.sampleAt + 1) ?? row.sampleWord & 0xff),
    lengthHigh: bytes.get(row.lengthAt) ?? row.lengthHigh,
    effects: row.effects.map((e) => ({ ...e, value: bytes.get(e.at) ?? e.value })),
  };
}

export interface JoOldSample { start: number; length: number; volume: number }
/** Sample record `i` (0-based), or null when its PCM is not in the module. */
export function joOldSample(b: Uint8Array, i: number): JoOldSample | null {
  if (i < 0 || i >= JO_OLD_SAMPLE_COUNT) return null;
  const at = SAMPLES + i * SAMPLE_SIZE;
  const start = u16(b, at) * 0x10000 + u16(b, at + 2), length = 2 * u16(b, at + 4);
  return length > 0 && start >= PATTERNS && start + length <= b.length ? { start, length, volume: Math.min(b[at + 0x12], 64) } : null;
}
