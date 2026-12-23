/**
 * psaGrid.ts - the Professional Sound Artists cell: what its replayer does with the four bytes, and the way back.
 *
 * A cell is [note, instrument, effect, param] (third-party/nuade/players/professionalsoundartists read_note, voice_row, row_effect):
 * - note: 1-based into 37 periods (856 .. 107), grid C-1 = 13. The player's table holds one more word that is no note (22356).
 * - instrument: 0-based, read only when the note starts it.
 * - effect bit 7: the note sets the period only. No instrument starts and C, D, F and 5 of the row do nothing. Shown as a note without instrument.
 * - F: the row lasts param + 1 ticks (129 and up: 1 tick). 5: ends the sustain of the envelope, param not read. D: param not read.
 * - A: param below 0x80 raises the volume, bit 7 set lowers it by the low seven bits.
 */
import type { TrackerCell } from '@/types';
import { PSA_FX } from './commandStreamEffectGlyphs';

export const PSA_NOTES = 37;
export const PSA_CELL_SIZE = 4;
const NOTE_BASE = 12;
const NOTE_OFF = 97;
const KEY_OFF = 20; // K
const PERIOD_ONLY = 0x80;
const [TONE_PORTA, RELEASE, VOLUME_SLIDE, SET_VOLUME, BREAK, SPEED] = [3, 5, 0xa, 0xc, 0xd, 0xf];
/** Effects the replayer runs on the row's first tick only: a period-only note skips them. */
const ROW_EFFECTS = [RELEASE, SET_VOLUME, BREAK, SPEED];

/** Ticks a row lasts after speed byte `param`: the counter runs down through 0 to a negative signed byte. */
export const psaTicks = (param: number): number => (param <= 128 ? param + 1 : 1);

/** The effect columns of an effect the player runs; [0, 0] for one it does nothing with. */
function shownEffect(effect: number, param: number): [number, number] {
  switch (effect) {
    case 0: case 1: case 2: case TONE_PORTA: case 4: case SET_VOLUME: return [effect, param];
    case RELEASE: return [KEY_OFF, 0];
    case BREAK: return [BREAK, 0];
    case SPEED: { const ticks = psaTicks(param); return ticks < 0x20 ? [SPEED, ticks] : [PSA_FX.speed, ticks]; }
    case VOLUME_SLIDE: {
      const by = param & 0x7f, down = param >= 0x80;
      if (by > 15) return [down ? PSA_FX.volumeDown : PSA_FX.volumeUp, by];
      return [VOLUME_SLIDE, down ? by : by << 4];
    }
    default: return [0, 0];
  }
}

/** The effect and param bytes of a grid effect, or why there are none. */
function storedEffect(effTyp: number, eff: number): [number, number] | string {
  switch (effTyp) {
    case 0: case 1: case 2: case TONE_PORTA: case 4: return [effTyp, eff];
    case KEY_OFF: return eff ? 'this format releases a note at the start of a row only (K00)' : [RELEASE, 0];
    case BREAK: return eff ? 'a pattern break always goes to row 0 in this format (D00)' : [BREAK, 0];
    case SET_VOLUME: return eff > 0x40 ? 'the highest volume is C40' : [SET_VOLUME, eff];
    case SPEED: return eff > 0x1f ? 'this format has no tempo, only a speed (F01 to F1F)' : [SPEED, Math.max(eff - 1, 0)];
    case PSA_FX.speed: return eff > 129 ? 'a row lasts at most 129 ticks' : [SPEED, Math.max(eff - 1, 0)];
    case VOLUME_SLIDE:
      if (eff >> 4 && eff & 15) return 'a volume slide goes up (Ax0) or down (A0x), not both';
      return [VOLUME_SLIDE, eff >> 4 || PERIOD_ONLY | eff];
    case PSA_FX.volumeUp: return eff > 0x7f ? 'a volume slide moves by at most 7F' : [VOLUME_SLIDE, eff];
    case PSA_FX.volumeDown: return eff > 0x7f ? 'a volume slide moves by at most 7F' : [VOLUME_SLIDE, PERIOD_ONLY | eff];
    default: return 'this format has the effects 0, 1, 2, 3, 4, A, C, D, F and K only';
  }
}

export function decodePsaCell(bytes: Uint8Array): TrackerCell {
  const hasNote = bytes[0] >= 1 && bytes[0] <= PSA_NOTES;
  const periodOnly = (bytes[2] & PERIOD_ONLY) !== 0;
  const effect = bytes[2] & 0x7f;
  const [effTyp, eff] = periodOnly && ROW_EFFECTS.includes(effect) ? [0, 0] : shownEffect(effect, bytes[3]);
  const cell = { note: hasNote ? bytes[0] + NOTE_BASE : 0, instrument: hasNote && !periodOnly ? bytes[1] + 1 : 0, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 };
  // A release on a row without a note is a note off.
  return bytes[0] === 0 && effTyp === KEY_OFF ? { ...cell, note: NOTE_OFF, effTyp: 0 } : cell;
}

/** The four bytes of `cell`. A cell that shows what is stored keeps its bytes, the ones the player does not read included. */
export function encodePsaCell(cell: TrackerCell, stored: Uint8Array = new Uint8Array(PSA_CELL_SIZE)): Uint8Array {
  const was = decodePsaCell(stored);
  const sameEffect = cell.effTyp === was.effTyp && cell.eff === was.eff;
  if (cell.note === was.note && cell.instrument === was.instrument && sameEffect) return stored.slice(0, PSA_CELL_SIZE);
  if (cell.note === NOTE_OFF) return Uint8Array.of(0, stored[1], RELEASE, 0);
  const note = cell.note === was.note ? stored[0] : cell.note === 0 ? 0 : cell.note - NOTE_BASE;
  const plays = note !== 0 && cell.instrument > 0;
  // An effect the grid shows keeps its bytes (a speed of 200 and one of 0 are both F01); an empty one leaves nothing behind.
  const effect = sameEffect && (cell.effTyp || cell.eff) ? [stored[2] & 0x7f, stored[3]] : storedEffect(cell.effTyp, cell.eff);
  if (typeof effect === 'string' || note < 0 || note > 0xff) return stored.slice(0, PSA_CELL_SIZE);
  return Uint8Array.of(note, plays ? cell.instrument - 1 : stored[1], effect[0] | (note !== 0 && !plays ? PERIOD_ONLY : 0), effect[1]);
}

/**
 * Why the format cannot store or play `cell`, or null. `column` is the voice's stored cells of the pattern, for an arpeggio that
 * runs on a note of another row.
 */
export function psaCellRefusal(cell: TrackerCell, column: Uint8Array[], row: number, instruments: number): string | null {
  const stored = column[row]!;
  const was = decodePsaCell(stored);
  if (cell.volume || cell.effTyp2 || cell.eff2) return 'this format has one effect and no volume column: a volume is the effect Cxx';
  const sameEffect = cell.effTyp === was.effTyp && cell.eff === was.eff;
  if (cell.note === was.note && cell.instrument === was.instrument && sameEffect) return null;
  if (cell.note === NOTE_OFF) {
    return (cell.effTyp && cell.effTyp !== KEY_OFF) || cell.eff ? 'a note off takes the place of the effect in this format: clear the effect first' : null;
  }
  if (cell.note !== 0 && cell.note !== was.note && (cell.note <= NOTE_BASE || cell.note > NOTE_BASE + PSA_NOTES)) return 'this format plays the notes C-1 to C-4';
  if (cell.instrument > instruments && cell.instrument !== was.instrument) return `the song has the instruments 1 to ${instruments}`;
  if (cell.note === 0 && cell.instrument && cell.instrument !== was.instrument) return 'an instrument needs a note on the same row';
  if (!sameEffect) {
    const effect = storedEffect(cell.effTyp, cell.eff);
    if (typeof effect === 'string') return effect;
  }
  if (cell.note !== 0 && cell.instrument === 0) {
    if (cell.effTyp === TONE_PORTA) return 'a slide to a note needs an instrument number: without one the note changes at once';
    if ([KEY_OFF, SET_VOLUME, BREAK, SPEED, PSA_FX.speed].includes(cell.effTyp)) return 'a note without an instrument runs no C, D, F or K in this format';
  }
  // The arpeggio adds its nibbles to the table index of the last note that was set (a slide target does not set it).
  const next = encodePsaCell(cell, stored);
  const after = column.map((bytes, r) => (r === row ? next : bytes));
  const setsNote = (b: Uint8Array): boolean => b[0] !== 0 && b[2] !== TONE_PORTA;
  let from = row;
  while (from > 0 && !setsNote(after[from]!)) from--;
  const base = setsNote(after[from]!) ? after[from]![0] : 0;
  for (let r = row; base > 0 && r < after.length && (r === row || !setsNote(after[r]!)); r++) {
    const b = after[r]!;
    if ((b[2] & 0x7f) === 0 && base + Math.max(b[3] >> 4, b[3] & 15) > PSA_NOTES) return `the arpeggio on row ${r} would go above C-4, the highest note of this format`;
  }
  return null;
}
