/**
 * DeltaMusic1Encoder — Encodes TrackerCell back to DeltaMusic 1.0 (.dm1) format.
 *
 * Cell encoding (4 bytes per row):
 *   byte[0]: instrument (0-based)
 *   byte[1]: note (0 = no note; 1-83 = DM1 period index)
 *   byte[2]: effect type
 *   byte[3]: effect argument
 *
 * DeltaMusic uses 16-row blocks (not 64), assembled from 4 track sequences.
 *
 * Note mapping: DeltaMusic1Notes.noteToDM1Index, the inverse of the name the
 * parser gives a note byte (the pitch heard: the period it plays, plus the
 * wave shift of a synth instrument). Several bytes share a name, so an
 * unchanged note keeps the stored byte, and a cell from the parser's
 * decodeCell gets the exact byte in its `period` back verbatim.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { dm1IndexToNote, noteToDM1Index } from '@/lib/import/formats/DeltaMusic1Notes';

/** `wave` = dm1WaveShift of the instrument that plays the cell. */
function encodeDeltaMusic1Cell(cell: TrackerCell, stored?: Uint8Array, wave = 0): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: instrument (parser stores as 1-based; DM1 file uses 0-based)
  const instr = cell.instrument ?? 0;
  out[0] = instr > 0 ? (instr - 1) & 0xFF : 0;

  // Byte 1: note index - the stored byte while it still names the note, the exact source byte when decodeCell left it
  // in the carrier, else the index that sounds the grid note.
  if (stored && dm1IndexToNote(stored[1], wave) === note) out[1] = stored[1];
  else out[1] = cell.period !== undefined ? cell.period & 0xFF : noteToDM1Index(note, wave);

  // Byte 2-3: effect type + param
  out[2] = (cell.effTyp ?? 0) & 0xFF;
  out[3] = (cell.eff ?? 0) & 0xFF;

  // Over a stored module cell the effect bytes stay: the grid shows them XM-mapped (parser), not as the raw codes.
  // Instrument and effect edits go through the layout effectPatches (DeltaMusic1Notes gridEffectToDm1).
  if (stored && stored.length >= 4) {
    out[2] = stored[2];
    out[3] = stored[3];
  }

  return out;
}

registerPatternEncoder('deltaMusic1', () => encodeDeltaMusic1Cell);

export { encodeDeltaMusic1Cell };
