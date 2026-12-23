/**
 * DeltaMusic2Encoder — Encodes TrackerCell back to Delta Music 2.0 (.dm2) format.
 *
 * Cell encoding (4 bytes per row in block):
 *   byte[0]: note index (0 = no note; 1-84 = index into the module's period table at 0xAE2)
 *   byte[1]: instrument (0-based in file, parser converts to 1-based)
 *   byte[2]: effect type
 *   byte[3]: effect argument
 *
 * Note mapping:
 *   Index 25 plays period 1712 = C-0, 49 plays 428 = C-2, so grid pitch = index - 24. Indices 1-12 lie under the
 *   grid's lowest name and show as c_1; 73-84 all play period 113 and keep their linear names (C-4..B-4).
 *
 * Effect mapping:
 *   decodeCell stores the DM2 effect command + argument VERBATIM (raw native codes), so
 *   encode writes them straight back to bytes[2]/[3] — a byte-exact inverse. DM2 is played
 *   by the dedicated deltamusic2-wasm replayer from these raw bytes, not the XM effect engine.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { NOTE_LOWEST, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

/** Note index minus grid pitch. */
const DM2_INDEX_BASE = 24;
/** Last index the period table holds. */
const DM2_LAST_INDEX = 84;

/** DM2 note byte -> grid note (0 = no note). */
export function dm2ByteToNote(byte: number): number {
  return byte === 0 ? 0 : pitchToNoteValue(byte - DM2_INDEX_BASE) || (byte < DM2_INDEX_BASE ? NOTE_LOWEST : 0);
}

/** Grid note -> DM2 note byte; 0 for a note the format cannot play (above B-4, note 60). */
export function noteToDm2Byte(note: number): number {
  const pitch = noteValueToPitch(note);
  return pitch === null || pitch + DM2_INDEX_BASE > DM2_LAST_INDEX ? 0 : pitch + DM2_INDEX_BASE;
}

function encodeDeltaMusic2Cell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: note index, as typed (the transpose is applied at play time). An unchanged note keeps its byte.
  out[0] = stored && dm2ByteToNote(stored[0]) === note ? stored[0] : noteToDm2Byte(note);

  // Byte 1: instrument (parser converts 0-based to 1-based; reverse: 1-based to 0-based)
  const instr = cell.instrument ?? 0;
  out[1] = instr > 0 ? (instr - 1) & 0xFF : 0;

  // Bytes 2-3: effect command + argument, written VERBATIM. decodeDeltaMusic2Cell stores the
  // native DM2 effect/arg raw codes (not an XM remap), so encode is their exact inverse and
  // the codec is byte-exact over real pattern data. DM2 is played by the dedicated
  // deltamusic2-wasm replayer from these raw bytes; a lossy XM→DM2 remap here dropped
  // arpeggio-table-0 (`08 00`) and rounded the volume args. See DeltaMusic2Parser.decodeCell.
  out[2] = (cell.effTyp ?? 0) & 0xFF;
  out[3] = (cell.eff ?? 0) & 0xFF;

  // Over a stored module cell the effect bytes stay: the grid shows them XM-mapped (parser), not as the raw codes.
  // Instrument and effect edits go through the layout effectPatches (DeltaMusic2Parser gridEffectToDm2).
  if (stored && stored.length >= 4) {
    out[2] = stored[2];
    out[3] = stored[3];
  }

  return out;
}

registerPatternEncoder('deltaMusic2', () => encodeDeltaMusic2Cell);

export { encodeDeltaMusic2Cell };
