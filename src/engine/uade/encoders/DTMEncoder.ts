/**
 * DTMEncoder — Encodes TrackerCell back to Digital Tracker (.dtm) format.
 *
 * Supports two variants:
 *
 * PT Format (ProTracker compatible, 4 bytes):
 *   Same as standard MOD encoding — uses MODEncoder.
 *
 * 2.04 Format (4 bytes):
 *   byte[0]: note as BCD (hi=octave, lo=semitone)
 *   byte[1]: (volume << 2) | (instrHi & 0x03)
 *   byte[2]: (instrLo << 4) | (effect & 0x0F)
 *   byte[3]: effect parameter
 *
 * Note mapping for 2.04: XM note → BCD = octave*16 + semitone
 *   Parser: (d0 >> 4) * 12 + (d0 & 0x0F) → grid note (FT2 naming)
 *   Reverse: raw = grid, octave = floor(raw/12), semi = raw%12
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder, fourBitEffect } from '../UADEPatternEncoder';
import { encodeMODCell } from './MODEncoder';

/**
 * Encode a TrackerCell to DTM 2.04 format (4 bytes).
 */
function encodeDTM204Cell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: note as BCD, the inverse of DTMParser decode204Cell (grid = octave*12 + semitone)
  const raw = note;
  if (note > 0 && note !== 97 && raw >= 0) {
    out[0] = ((Math.floor(raw / 12) & 0x0F) << 4) | (raw % 12);
  }

  // Byte 1: (volField << 2) | instrHi. volField 0 = no volume, N+1 = set volume N (0-62);
  // the grid holds the XM volume column (0x10 + N), 0 = empty.
  const vol = cell.volume ?? 0;
  const volField = vol >= 0x10 && vol <= 0x50 ? Math.min(62, vol - 0x10) + 1 : 0;
  const instr = cell.instrument ?? 0;
  out[1] = (volField << 2) | ((instr >> 4) & 0x03);

  // Byte 2: (instrLo << 4) | effect
  const { effTyp, eff } = fourBitEffect(cell);
  out[2] = ((instr & 0x0F) << 4) | effTyp;

  // Byte 3: effect param
  out[3] = eff & 0xFF;

  return out;
}

// Register both variants
registerPatternEncoder('dtm_pt', () => encodeMODCell);
registerPatternEncoder('dtm_204', () => encodeDTM204Cell);

export { encodeDTM204Cell };
