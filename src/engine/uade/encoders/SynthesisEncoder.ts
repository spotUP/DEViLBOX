/**
 * SynthesisEncoder — Encodes TrackerCell back to Synthesis (.syn) format.
 *
 * Cell encoding (4 bytes):
 *   byte[0]: note (period index; 0 = no note)
 *   byte[1]: instrument
 *   byte[2]: (arpeggio << 4) | (effect & 0x0F)
 *   byte[3]: effect argument
 *
 * Note mapping: synNoteToXM maps index → 13 + (idx - 49) = idx - 36
 *   Reverse: xmNote → idx = xmNote + 36
 */

import type { TrackerCell } from '@/types';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { registerPatternEncoder } from '../UADEPatternEncoder';

/** The note byte that mutes the channel (synthesis.c). */
export const SYN_NOTE_STOP = 0x7f;
/** The last note of the player's period table (syn_periods). */
export const SYN_NOTE_LAST = 108;

function encodeSynthesisCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: note (reverse of synNoteToXM: pitch = idx - 36 → idx = pitch + 36; c_1..b_1 are idx 25..36).
  if (note === 97) {
    out[0] = SYN_NOTE_STOP;
  } else if (note !== 0) {
    out[0] = Math.max(0, Math.min(255, (noteValueToPitch(note) ?? note) + 36));
  } else if (stored && stored[0] !== 0 && pitchToNoteValue(stored[0] - 36) === 0) {
    out[0] = stored[0]; // a note the grid cannot name shows empty: an edit of another field must not erase it
  }

  // Byte 1: instrument
  out[1] = (cell.instrument ?? 0) & 0xFF;

  // Byte 2: arpeggio (high nibble) | effect (low nibble). The grid has no field
  // for the arpeggio, so an edit keeps the stored high nibble (the layout sets
  // encodeOverStored); without a stored cell (a new file) it is 0.
  const storedArpeggio = stored && stored.length >= 3 ? stored[2] & 0xF0 : 0;
  out[2] = storedArpeggio | ((cell.effTyp ?? 0) & 0x0F);

  // Byte 3: effect argument
  out[3] = (cell.eff ?? 0) & 0xFF;

  // Over a stored track line only the note is the grid's: the grid instrument carries the position's sound transpose
  // and the effects show XM-mapped (parser), so the stored bytes stay.
  // shortcut: instrument and effect edits are not stored over a module line, upgrade with a sound-transpose
  // un-shift and an XM -> Synthesis effect map.
  if (stored && stored.length >= 4) out.set(stored.subarray(1, 4), 1);

  return out;
}

registerPatternEncoder('synthesis', () => encodeSynthesisCell);

export { encodeSynthesisCell };
