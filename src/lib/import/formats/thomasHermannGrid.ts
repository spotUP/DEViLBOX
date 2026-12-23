/**
 * thomasHermannGrid.ts - the Thomas Hermann grid: which rows the player reads, what a cell's three bytes do, and the way back
 * (third-party/nuade/players/thomashermann thm_module.c and thomashermann.c).
 *
 * A tune is a run of song positions. A position byte wraps: a tune that starts at 0xff goes on at 0. Every voice has its own table
 * of 256 pattern pointers and its own list of 256 signed transpositions, both indexed by the position.
 *
 * A cell is [note, instrument, flags]:
 * - note = (index << 4) | octave nibble. index 0..11 is C to B over the period table; nibble 0xf, 0, 1, 2 plays the period x4, x2, x1 and
 *   x0.5 (nibble 1 = 428 = C-2). The transposition of the position is added when it plays, so it is never in the cell.
 * - 0xcf starts the instrument again at its own period, 0xdf releases, 0xef stops the voice, 0xff does nothing.
 * - flags bit 0 slides from the last pitch, bit 1 leaves the voice running on the tick before the row. Read on notes and 0xcf only.
 * - instrument: 1-based (record 0 is empty). Read on notes and 0xcf only, so it is shown there only.
 */
import type { TrackerCell } from '@/types';
import { THM_FX } from './commandStreamEffectGlyphs';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';

export const THM_VOICES = 4;
export const THM_CELL_SIZE = 3;
export const THM_INSTRUMENTS = 0x14c0;
export const THM_INSTRUMENT_SIZE = 0x30;
const [LOOP, LAST, START, INSTRUMENT_COUNT, LAST_ROW, SPEED, BASE, VOICE_OFF] = [0x20, 0x21, 0x22, 0x23, 0x29, 0x2c, 0x2e, 0x32];
const [PATTERNS, TRANSPOSITIONS, POSITIONS] = [0x40, 0x1040, 256];
const [RETRIGGER, RELEASE, STOP, NOTHING] = [0xcf, 0xdf, 0xef, 0xff];
/** The highest note that sounds: the player starts nothing at a period of 0x82 or less. */
const HIGHEST = 45;
const HIGHEST_STORED = 60;

const u32 = (b: Uint8Array, at: number): number => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

export interface ThmTune { loop: number; last: number; start: number; speed: number }
/** The replayer names the tunes of the two modules it knows by their size; any other module has one tune, from its header. */
const FIVE: ThmTune[] = [[0x11, 0x5a, 0xff, 3], [0x60, 0x85, 0x5f, 5], [0x90, 0xb5, 0x8f, 5], [0xc0, 0xc7, 0xbf, 3], [0xd5, 0xd6, 0xcf, 3]]
  .map(([loop, last, start, speed]) => ({ loop: loop!, last: last!, start: start!, speed: speed! }));
const THREE: ThmTune[] = [[0x00, 0x6f, 0xfe, 3], [0x80, 0x87, 0x7f, 3], [0x89, 0x89, 0x88, 3]]
  .map(([loop, last, start, speed]) => ({ loop: loop!, last: last!, start: start!, speed: speed! }));

export function thmTunes(b: Uint8Array): ThmTune[] {
  let end = 0;
  for (let i = 0; i < POSITIONS * THM_VOICES; i++) end = Math.max(end, u32(b, PATTERNS + i * 4) - u32(b, BASE));
  if (end + 0x40 === 0x2e10) return FIVE;
  if (end + 0x40 === 0x2780) return THREE;
  return [{ loop: b[LOOP]!, last: b[LAST]!, start: b[START]! < 0x80 ? 0xff : b[START]!, speed: b[SPEED]! }];
}

/** The position bytes of a tune in the order they play, the first pass. */
export const thmPositions = (t: ThmTune): number[] => Array.from({ length: ((t.last - t.start) & 0xff) + 1 }, (_, i) => (t.start + i) & 0xff);

export const thmRows = (b: Uint8Array): number => b[LAST_ROW]! + 1;
export const thmInstrumentCount = (b: Uint8Array): number => b[INSTRUMENT_COUNT]!;
export const thmTransposition = (b: Uint8Array, voice: number, position: number): number => (b[TRANSPOSITIONS + voice * POSITIONS + position]! << 24) >> 24;

/** The file offset of a cell, -1 when the pattern is outside the module. */
export function thmCellOffset(b: Uint8Array, voice: number, position: number, row: number): number {
  const at = u32(b, PATTERNS + (voice * POSITIONS + position) * 4) - u32(b, BASE);
  return at >= 0 && at + thmRows(b) * THM_CELL_SIZE <= b.length ? at + row * THM_CELL_SIZE : -1;
}

export function thmTuneAudible(b: Uint8Array, tune: number): boolean {
  const t = thmTunes(b)[tune];
  if (!t) return false;
  return thmPositions(t).some((p) => [0, 1, 2, 3].some((v) => Array.from({ length: thmRows(b) }, (_, r) => thmCellOffset(b, v, p, r)).some((at) => {
    const cell = at < 0 ? null : decodeThomasHermannCell(b.subarray(at, at + THM_CELL_SIZE));
    return !!cell && cell.note > 0 && cell.note < NOTE_OFF_VALUE && cell.instrument > 0 && cell.instrument <= thmInstrumentCount(b);
  })));
}

export function decodeThomasHermannCell(bytes: Uint8Array): TrackerCell {
  const [n, instrument] = [bytes[0]!, bytes[1]!];
  const flags = bytes[2]! & 3;
  const cell: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const nibble = n & 15;
  if (n < 0xc0 && (nibble === 15 || nibble <= 3)) {
    return { ...cell, note: ((nibble + 1) & 15) * 12 + (n >> 4) + 1, instrument, effTyp: flags ? THM_FX.start : 0, eff: flags };
  }
  if (n === RETRIGGER) return { ...cell, instrument, effTyp: THM_FX.retrigger, effTyp2: flags ? THM_FX.start : 0, eff2: flags };
  if (n === RELEASE) return { ...cell, note: NOTE_OFF_VALUE };
  if (n === STOP) return { ...cell, effTyp: THM_FX.stop };
  return cell;
}

const FIELDS = ['note', 'instrument', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;
const unchanged = (cell: TrackerCell, stored: Uint8Array): boolean => {
  const was = decodeThomasHermannCell(stored);
  return FIELDS.every((f) => (cell[f] ?? 0) === (was[f] ?? 0));
};
const isNote = (note: number): boolean => note >= 1 && note <= HIGHEST_STORED;
/** The effects of a cell, from either column. */
const effectsOf = (cell: TrackerCell): Array<[number, number]> =>
  ([[cell.effTyp ?? 0, cell.eff ?? 0], [cell.effTyp2 ?? 0, cell.eff2 ?? 0]] as Array<[number, number]>).filter(([typ, eff]) => typ || eff);

/** The three bytes of `cell`. A cell that shows what is stored keeps its bytes, the ones the player does not read included. */
export function encodeThomasHermannCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  if (stored && unchanged(cell, stored)) return stored.slice(0, THM_CELL_SIZE);
  const note = cell.note ?? 0;
  const effects = effectsOf(cell);
  const has = (typ: number): boolean => effects.some(([t]) => t === typ);
  const flags = (effects.find(([t]) => t === THM_FX.start)?.[1] ?? 0) & 3;
  const byte = isNote(note) ? ((note - 1) % 12 << 4) | ((Math.floor((note - 1) / 12) + 15) % 16)
    : note === NOTE_OFF_VALUE ? RELEASE : has(THM_FX.retrigger) ? RETRIGGER : has(THM_FX.stop) ? STOP : NOTHING;
  return Uint8Array.of(byte, (cell.instrument ?? 0) & 0xff, flags | ((stored?.[2] ?? 0) & ~3));
}

/** Every transposition the stored cell at `off` plays under, in all tunes. */
function transpositionsAt(b: Uint8Array, off: number): number[] {
  const found = new Set<number>();
  const positions = new Set(thmTunes(b).flatMap(thmPositions));
  for (let v = 0; v < THM_VOICES; v++) for (const p of positions) {
    const from = thmCellOffset(b, v, p, 0);
    if (from >= 0 && off >= from && off < from + thmRows(b) * THM_CELL_SIZE && (off - from) % THM_CELL_SIZE === 0) found.add(thmTransposition(b, v, p));
  }
  return [...found];
}

/** Whether the player sounds `note` transposed: it carries into the next octave once only. */
const sounds = (note: number, by: number): boolean => {
  const index = (note - 1) % 12 + by;
  return index >= -12 && index < 24 && note + by >= 1 && note + by <= HIGHEST;
};

/** Why the format cannot store or play `cell` in the bytes at `off`, or null. */
export function thomasHermannCellRefusal(b: Uint8Array, voice: number, off: number, cell: TrackerCell): string | null {
  if (cell.volume) return 'this format has no volume column: the volume belongs to the instrument';
  const stored = b.subarray(off, off + THM_CELL_SIZE);
  if (unchanged(cell, stored)) return null;
  if (b[VOICE_OFF + voice]) return 'this voice is switched off in the song';
  const note = cell.note ?? 0;
  const instrument = cell.instrument ?? 0;
  const effects = effectsOf(cell);
  const retrigger = effects.some(([t]) => t === THM_FX.retrigger);
  const stop = effects.some(([t]) => t === THM_FX.stop);
  const start = effects.find(([t]) => t === THM_FX.start);
  if (effects.some(([t]) => t !== THM_FX.start && t !== THM_FX.retrigger && t !== THM_FX.stop)) return 'this format has the effects S (slide), R (retrigger) and X (stop) only';
  if (effects.length === 2 && effects[0]![0] === effects[1]![0]) return 'the same effect twice on a row has no place in this format';
  if (effects.some(([t, eff]) => t !== THM_FX.start && eff)) return 'R and X have no parameter';
  if (start && (start[1] < 1 || start[1] > 3)) return 'S takes 1 (slide from the last note), 2 (do not stop the voice before the note) or 3 (both)';
  if (note && !isNote(note) && note !== NOTE_OFF_VALUE) return 'this format plays the notes C-0 to G#3';
  if ((note ? 1 : 0) + (retrigger ? 1 : 0) + (stop ? 1 : 0) > 1) return 'a row holds one of note, note off, R and X in this format';
  if (!isNote(note) && !retrigger) {
    if (start) return 'S needs a note or R on the same row';
    return instrument ? 'an instrument needs a note or R on the same row' : null;
  }
  const count = thmInstrumentCount(b);
  if (instrument < 1 || instrument > count) return `a note needs one of the instruments 1 to ${count}`;
  // Another type maps the octaves to parts of a longer sample; no known song has one, so its notes are not written.
  if (b[THM_INSTRUMENTS + instrument * THM_INSTRUMENT_SIZE + 3] !== 1) return 'notes for this kind of instrument (several octaves in one sample) cannot be written yet';
  if (!isNote(note)) return null;
  const bad = transpositionsAt(b, off).find((by) => !sounds(note, by));
  if (bad === undefined) return null;
  return bad ? `the song plays this row transposed by ${bad}, and that note is outside C-0 to G#3` : 'this format plays the notes C-0 to G#3';
}
