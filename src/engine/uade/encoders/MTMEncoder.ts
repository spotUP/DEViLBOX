/**
 * MTMEncoder — Encodes TrackerCell back to MultiTracker (.mtm) format.
 *
 * Cell encoding (3 bytes per track row):
 *   byte[0]: (rawNote << 2) | (instrHi & 0x03)
 *   byte[1]: (instrLo << 4) | (cmd & 0x0F)
 *   byte[2]: param
 *
 * Note mapping: mtmNoteToXM maps raw note (semitone) to XM note
 *   rawNote = (noteInstr >> 2), clamped to 96
 *   Reverse: XM note → rawNote directly (XM notes map ~1:1)
 *
 * Instrument: split across byte[0] bits[1:0] (high 2 bits) and byte[1] bits[7:4] (low 4 bits)
 *   Parser: instr = ((noteInstr & 0x03) << 4) | (instrCmd >> 4)
 *   Reverse: instrHi = (instr >> 4) & 0x03, instrLo = instr & 0x0F
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder, fourBitEffect } from '../UADEPatternEncoder';

/** Note byte (rawNote << 2) of an XM note: the inverse of the parser's rawNote + 25 (clamped to 96). */
function mtmNoteByte(note: number): number {
  return note > 0 ? (Math.max(1, Math.min(63, note - 25)) << 2) & 0xFC : 0;
}

function encodeMTMCell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(3);
  const note = cell.note ?? 0;
  const instr = cell.instrument ?? 0;

  // Byte 0: (rawNote << 2) | instrHi
  out[0] = mtmNoteByte(note) | ((instr >> 4) & 0x03);

  // Byte 1: (instrLo << 4) | cmd
  const { effTyp, eff } = fourBitEffect(cell);
  out[1] = ((instr & 0x0F) << 4) | effTyp;

  // Byte 2: param
  out[2] = eff & 0xFF;

  // Byte-exact carrier restore. The note byte is lossy (decode adds 25 and clamps to
  // 96) and mapMTMEffect is many-to-one, so the derivations above cannot reproduce the
  // original 3 bytes. When decodeCell stashed the exact source bytes in the invisible
  // period/pan/cutoff carriers, reproduce them verbatim. Edited grid cells lack the
  // carriers and keep the canonical derivation above.
  if (cell.period !== undefined && cell.pan !== undefined && cell.cutoff !== undefined) {
    out[0] = cell.period & 0xFF;
    out[1] = cell.pan & 0xFF;
    out[2] = cell.cutoff & 0xFF;
  }

  return out;
}

registerPatternEncoder('mtm', () => encodeMTMCell);

export { encodeMTMCell, mtmNoteByte };
