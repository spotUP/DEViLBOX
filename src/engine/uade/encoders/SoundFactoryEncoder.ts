/**
 * SoundFactoryEncoder — Encodes TrackerCell back to Sound Factory (.psf) format.
 *
 * Sound Factory uses an opcode-based streaming format, NOT fixed-size cells.
 * Notes are 3 bytes: opcode (0x00-0x7F note index) + uint16 BE duration.
 *
 * Note mapping: grid notes name the audible pitch, which depends on the
 * instrument (src/lib/import/formats/soundFactoryPitch.ts). The parser binds
 * `noteToOpcode` to its instruments (soundFactoryOpcodeFor); without it the
 * registered encoder uses the default (empty) instrument's inverse.
 *
 * Since PSF is a streaming opcode format, we encode each note cell as:
 *   byte[0]: note byte (0x00-0x7F, period table index)
 *   byte[1..2]: duration (uint16 BE, default 1 for new notes)
 *
 * For empty/rest cells, we encode as Pause opcode (0x80 + uint16 duration).
 *
 * The getCellFileOffset closure in the parser provides the actual file offsets
 * where each decoded cell originated, enabling chip RAM patching.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { soundFactoryOpcodeFor, SOUND_FACTORY_EMPTY_INSTRUMENT } from '@/lib/import/formats/soundFactoryPitch';

/** Note opcode (0..127) for a grid note on an instrument id; -1 when none plays it. */
export type SoundFactoryNoteToOpcode = (gridNote: number, instrument: number) => number;

const defaultNoteToOpcode: SoundFactoryNoteToOpcode = (gridNote) =>
  soundFactoryOpcodeFor(SOUND_FACTORY_EMPTY_INSTRUMENT, gridNote);

export function encodeSoundFactoryCell(
  cell: TrackerCell,
  noteToOpcode: SoundFactoryNoteToOpcode = defaultNoteToOpcode,
): Uint8Array {
  const out = new Uint8Array(3);
  const xmNote = cell.note ?? 0;

  if (xmNote > 0 && xmNote <= 96) {
    const noteByte = noteToOpcode(xmNote, cell.instrument ?? 0);
    // No opcode plays it on this instrument: no bytes, so the grid refuses the edit (encodeStoredCell).
    const edited = cell.period === undefined || cell.pan === undefined;
    if (edited && (noteByte < 0 || noteByte > 0x7F)) return new Uint8Array(0);
    out[0] = noteByte;
    // Duration = 1 tick (default for newly encoded notes)
    out[1] = 0;
    out[2] = 1;
  } else {
    // Empty/rest: Pause opcode (0x80) + uint16 duration = 1
    out[0] = 0x80;
    out[1] = 0;
    out[2] = 1;
  }

  // Byte-exact carrier restore. SoundFactoryParser.decodeCell stashes all 3 source bytes in
  // the invisible period/pan carriers (the note is a clamped lookup and the uint16 duration
  // is dropped from the XM view). Reproduce all 3 verbatim for an unedited cell; edited grid
  // cells lack the carriers and keep the derivation above.
  if (cell.period !== undefined && cell.pan !== undefined) {
    out[0] = (cell.period >> 8) & 0xFF;
    out[1] = cell.period & 0xFF;
    out[2] = cell.pan & 0xFF;
  }

  return out;
}

registerPatternEncoder('soundFactory', () => (cell: TrackerCell) => encodeSoundFactoryCell(cell));
