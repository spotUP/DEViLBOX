/**
 * SpeedySystemEncoder - Speedy System (.ss) pattern codec (third-party/nuade/players/speedysystem/ss_module.c).
 *
 * A stored pattern is 16 rows of one voice, each a 3 byte cell [first, second, third] packed with two run codes:
 * 0x90 n = n cells of FF FF FF (song end), 0x92 n = n empty cells (00 00 00); every other cell is literal.
 * Note cell: first = (octave << 4) | note nibble (octave 1..4, nibble 1..12): grid note = (octave - 1) * 12 + nibble + 1,
 * which is periodToNote of the period the player writes (nibble 1 of octave 3 = 404 = note 26; nibble 12 = 214 = note 37);
 * second = attack/release delay nibbles (D effect, 0xFF = no sound); third = sample number (instrument = third + 1, a
 * third above 0x30 is the X effect of the second column).
 * Effect cell: first 0x50 adds to and 0x51 subtracts from the period each tick, shown as 2xx / 1xx with the low byte of
 * the 16-bit amount and its high byte as H in the second column; first 0x52..0x8F ends the slide (E).
 * Every other cell does nothing in the player (a first of 0xFF ends the song on voice 0 only): it is shown empty and its
 * bytes travel in the cutoff / resonance / pan carriers, as Speedy A1 System does.
 * Measured against the nuade player on every tick of a whole song (speedyTickExactNuade.test.ts).
 */

import type { TrackerCell } from '@/types';
import { SS_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { registerVariableEncoder, refuseNotesOutside, type VariableLengthEncoder } from '../UADEPatternEncoder';

export const SS_ROWS = 16;
const FILL_END = 0x90;
const FILL_EMPTY = 0x92;
const SAMPLE_LAST = 0x30;
/** Grid note of octave 1, nibble 1 (period 1616). */
const NOTE_FIRST = 2;

const SLIDE_ADD = 0x50;
const SLIDE_SUB = 0x51;
const EFFECT_LAST = 0x8f;
const END_BYTE = 0xff;
/** Grid effects of the two slides: adding to the period lowers the pitch. */
const FX_SLIDE_DOWN = 2;
const FX_SLIDE_UP = 1;

const EMPTY_CELL: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

export function decodeSpeedySystemCell(b: ArrayLike<number>): TrackerCell {
  const [first, second, third] = [b[0], b[1], b[2]];
  const octave = first >> 4;
  const nibble = first & 15;
  if (octave >= 1 && octave <= 4 && nibble >= 1 && nibble <= 12) {
    const sample = third <= SAMPLE_LAST;
    return {
      ...EMPTY_CELL, note: (octave - 1) * 12 + nibble + 1, instrument: sample ? third + 1 : 0,
      effTyp: second ? SS_FX.delays : 0, eff: second, effTyp2: sample ? 0 : SS_FX.noSample, eff2: sample ? 0 : third,
    };
  }
  if (first === SLIDE_ADD || first === SLIDE_SUB) {
    return { ...EMPTY_CELL, effTyp: first === SLIDE_ADD ? FX_SLIDE_DOWN : FX_SLIDE_UP, eff: third, effTyp2: second ? SS_FX.amountHigh : 0, eff2: second };
  }
  if (first > SLIDE_SUB && first <= EFFECT_LAST) return { ...EMPTY_CELL, effTyp: SS_FX.slideEnd, eff: first, resonance: second, pan: third };
  if (octave >= 1 && octave <= 4 && nibble === 13) return { ...EMPTY_CELL, effTyp: SS_FX.unknownNote, eff: first, resonance: second, pan: third };
  return first || second || third ? { ...EMPTY_CELL, cutoff: first, resonance: second, pan: third } : { ...EMPTY_CELL };
}

/** The cell that ends the song on voice 0. */
export const isSpeedySystemEndCell = (c: TrackerCell): boolean => !c.note && !c.effTyp && c.cutoff === END_BYTE;

export function encodeSpeedySystemCell(c: TrackerCell): Uint8Array {
  const note = c.note ?? 0;
  const eff = (c.eff ?? 0) & 0xff;
  const eff2 = (c.eff2 ?? 0) & 0xff;
  if (note >= NOTE_FIRST && note < NOTE_FIRST + 48) {
    // a parameter typed on a note without an effect letter is its delay byte
    const delays = !c.effTyp || c.effTyp === SS_FX.delays ? eff : 0;
    const third = c.effTyp2 === SS_FX.noSample ? eff2 : Math.max(0, (c.instrument ?? 0) - 1) & 0xff;
    return Uint8Array.of((Math.floor((note - NOTE_FIRST) / 12) + 1) << 4 | ((note - NOTE_FIRST) % 12 + 1), delays, third);
  }
  const high = c.effTyp2 === SS_FX.amountHigh ? eff2 : 0;
  const [second, third] = [(c.resonance ?? 0) & 0xff, (c.pan ?? 0) & 0xff];
  if (c.effTyp === FX_SLIDE_DOWN) return Uint8Array.of(SLIDE_ADD, high, eff);
  if (c.effTyp === FX_SLIDE_UP) return Uint8Array.of(SLIDE_SUB, high, eff);
  if (c.effTyp === SS_FX.slideEnd) return Uint8Array.of(eff > SLIDE_SUB && eff <= EFFECT_LAST ? eff : SLIDE_SUB + 1, second, third);
  if (c.effTyp === SS_FX.unknownNote) return Uint8Array.of(eff, second, third);
  return Uint8Array.of((c.cutoff ?? 0) & 0xff, second, third);
}

/** Pack 16 rows: a run of identical empty or end cells becomes one run code, anything else is literal. */
export function packSpeedySystemRows(rows: TrackerCell[]): Uint8Array {
  const out: number[] = [];
  for (let r = 0; r < SS_ROWS; ) {
    const cell = encodeSpeedySystemCell(rows[r] ?? EMPTY_CELL);
    const fill = cell[0] === cell[1] && cell[1] === cell[2] && (cell[0] === 0 || cell[0] === 0xff) ? cell[0] : -1;
    if (fill < 0) { out.push(cell[0], cell[1], cell[2]); r++; continue; }
    let n = 1;
    while (r + n < SS_ROWS) {
      const next = encodeSpeedySystemCell(rows[r + n] ?? EMPTY_CELL);
      if (next[0] !== fill || next[1] !== fill || next[2] !== fill) break;
      n++;
    }
    out.push(fill === 0 ? FILL_EMPTY : FILL_END, n);
    r += n;
  }
  return Uint8Array.from(out);
}

/** The cells of the pattern stored at `offset` and the bytes it occupies, or null when it runs past the file. */
export function unpackSpeedySystemPattern(buf: Uint8Array, offset: number): { rows: TrackerCell[]; size: number } | null {
  const rows: TrackerCell[] = [];
  let at = offset;
  while (rows.length < SS_ROWS) {
    if (at < 0 || at + 3 > buf.length) return null;
    if (buf[at] === FILL_END || buf[at] === FILL_EMPTY) {
      const fill = buf[at] === FILL_END ? 0xff : 0;
      for (let n = buf[at + 1]; n > 0 && rows.length < SS_ROWS; n--) rows.push(decodeSpeedySystemCell([fill, fill, fill]));
      at += 2;
    } else {
      rows.push(decodeSpeedySystemCell(buf.subarray(at, at + 3)));
      at += 3;
    }
  }
  return { rows, size: at - offset };
}

export const speedySystemEncoder: VariableLengthEncoder = {
  formatId: 'speedySystem',
  refuseCell: refuseNotesOutside(NOTE_FIRST, NOTE_FIRST + 47),
  encodePattern: (rows) => packSpeedySystemRows(rows),
};

registerVariableEncoder(speedySystemEncoder);
