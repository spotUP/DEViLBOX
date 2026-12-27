/**
 * SoundMonEncoder — Encodes TrackerCell back to SoundMon/Brian Postma (.bp) format.
 *
 * Cell encoding (3 bytes per row):
 *   byte[0]: note (signed; 0 = no note)
 *   byte[1]: (sample << 4) | (effect & 0x0F)
 *   byte[2]: param (signed)
 *
 * Note: SoundMon uses 16-row blocks (not 64), and tracks are referenced via
 * track indirection. The encoder only handles cell→bytes conversion.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { noteToBpNote } from '@/lib/import/formats/SoundMonNotes';

/** The SoundMon option that does what a grid effect says (inverse of the parser's soundMonGridEffect); none: option 0 without a parameter. */
function soundMonOption(effTyp: number, eff: number, version3: boolean): [number, number] {
  switch (effTyp) {
    case 0x00: return [0, eff];
    case 0x01: return [4, eff];
    case 0x02: return [5, eff];
    case 0x04: return version3 ? [6, eff] : [0, 0];
    case 0x0B: return version3 ? [7, eff] : [0, 0];
    case 0x0E: return eff <= 1 ? [3, eff] : [0, 0];
    case 0x0F: return [2, eff];
    default: return [0, 0];
  }
}

function encodeSoundMonCell(cell: TrackerCell, version3 = true): Uint8Array {
  const out = new Uint8Array(3);
  const note = cell.note ?? 0;

  // Byte 0: note value. Several note bytes share a name (SoundMonNotes: all
  // below C-0 read as C-0), so an unedited cell gets the exact source byte
  // decodeCell stashed in the `period` carrier; an edited cell carries none
  // and takes the value that plays its note.
  out[0] = cell.period !== undefined ? cell.period & 0xFF : noteToBpNote(note) & 0xFF;

  // Bytes 1-2: sample and option, parameter. pan and cutoff carry the source option and parameter of an unedited cell.
  const [option, param] = cell.pan !== undefined && cell.cutoff !== undefined ? [cell.pan, cell.cutoff] : soundMonOption(cell.effTyp ?? 0, cell.eff ?? 0, version3);
  out[1] = (((cell.instrument ?? 0) & 0x0F) << 4) | option;
  out[2] = param & 0xFF;

  return out;
}

registerPatternEncoder('soundMon', () => (cell) => encodeSoundMonCell(cell));

export { encodeSoundMonCell };
