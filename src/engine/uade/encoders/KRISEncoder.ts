/**
 * KRISEncoder — Encodes TrackerCell back to KRIS Tracker format.
 *
 * Cell encoding (4 bytes per track row):
 *   byte[0]: noteByte (0xA8 or odd = empty; even 0x18-0x9E = valid)
 *   byte[1]: instrument (1-based)
 *   byte[2]: effect type (low nibble)
 *   byte[3]: effect parameter
 *
 * Note mapping:
 *   Parser: note = 25 + (noteByte - 0x18) / 2 + the order's transpose.
 *   This encoder is the inverse of the layout's decodeCell (stored note, no transpose); the layout's noteOffset
 *   carries the transpose, and encodeStoredCell takes the grid note back through it.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder, fourBitEffect } from '../UADEPatternEncoder';

function encodeKRISCell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: noteByte
  if (note >= 25) {
    const noteIdx = note - 25;
    const noteByte = noteIdx * 2 + 0x18;
    out[0] = Math.min(0x9E, noteByte) & 0xFF;
  } else {
    out[0] = 0xA8; // empty
  }

  // Byte 1: instrument
  out[1] = (cell.instrument ?? 0) & 0xFF;

  // Byte 2: effect type (low nibble)
  const { effTyp, eff } = fourBitEffect(cell);
  out[2] = effTyp;

  // Byte 3: effect param
  out[3] = eff & 0xFF;

  return out;
}

registerPatternEncoder('kris', () => encodeKRISCell);

export { encodeKRISCell };
