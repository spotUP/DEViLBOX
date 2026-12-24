/**
 * STPEncoder — Encodes TrackerCell back to SoundTracker Pro II (.stp) format.
 *
 * Cell encoding (4 bytes):
 *   byte[0]: instrument (1-based; 0 = no instrument)
 *   byte[1]: note (1-based; 0 = empty)
 *   byte[2]: effect command
 *   byte[3]: effect parameter
 *
 * Note mapping: grid note -> STP byte through stpPitch.gridNoteToStpByte
 * (byte = grid note + 11, via periodNotes; byte 48 = period 214 = C-3).
 *
 * Effect mapping: reverseSTPEffect, the reverse of convertSTPEffect; STPExporter uses the same function.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { gridNoteToStpByte } from '@/lib/import/formats/stpPitch';

/**
 * Reverse of the parser's convertSTPEffect() (command numbers: OpenMPT Load_stp.cpp). Maps XM effTyp/eff back to STP
 * command/param. This is a best-effort mapping — some XM effects have no STP
 * equivalent.
 */
export function reverseSTPEffect(effTyp: number, eff: number): { cmd: number; param: number } {
  if (effTyp === 0 && eff === 0) return { cmd: 0, param: 0 };

  switch (effTyp) {
    case 0x00: // Arpeggio
      return eff ? { cmd: 0x00, param: eff } : { cmd: 0, param: 0 };
    case 0x01: // Portamento up → STP 0x01
      return { cmd: 0x01, param: eff };
    case 0x02: // Portamento down → STP 0x02
      return { cmd: 0x02, param: eff };
    case 0x03: // Tone portamento → STP 0x13
      return { cmd: 0x13, param: eff };
    case 0x04: // Vibrato → STP 0x10
      return { cmd: 0x10, param: eff };
    case 0x07: // Tremolo → STP 0x11
      return { cmd: 0x11, param: eff };
    case 0x09: // Sample offset → STP 0x49
      return { cmd: 0x49, param: eff };
    case 0x0A: { // Volume slide → STP 0x0D (nibbles swapped)
      // XM: hi=up, lo=down → STP: hi=down, lo=up
      const up = (eff >> 4) & 0x0F;
      const down = eff & 0x0F;
      return { cmd: 0x0D, param: (down << 4) | up };
    }
    case 0x0B: // Position jump → STP 0x14
      return { cmd: 0x14, param: eff };
    case 0x0C: // Set volume → STP 0x0C
      return { cmd: 0x0C, param: Math.min(eff, 64) };
    case 0x0D: // Pattern break → STP 0x12
      return { cmd: 0x12, param: 0 };
    case 0x0E: { // Extended effects
      const subCmd = (eff >> 4) & 0x0F;
      const subParam = eff & 0x0F;
      switch (subCmd) {
        case 0x0: // Filter → STP 0x0E
          return { cmd: 0x0E, param: subParam ? 0 : 1 };
        case 0x1: // Fine portamento up → STP 0x09
          return { cmd: 0x09, param: subParam };
        case 0x2: // Fine portamento down → STP 0x0A
          return { cmd: 0x0A, param: subParam };
        case 0x9: // Retrigger → STP 0x22
          return { cmd: 0x22, param: subParam };
        case 0xA: // Fine volume slide up → STP 0x1D
          return { cmd: 0x1D, param: subParam }; // up in lo nibble
        case 0xB: // Fine volume slide down → STP 0x1D
          return { cmd: 0x1D, param: (subParam << 4) }; // down in hi nibble
        case 0xC: // Note cut → STP 0x20
          return { cmd: 0x20, param: subParam };
        case 0xD: // Note delay → STP 0x21
          return { cmd: 0x21, param: subParam };
        case 0x6: // Pattern loop → STP 0x4E
        case 0xE: // Pattern delay → STP 0x4E
          return { cmd: 0x4E, param: eff };
        default:
          return { cmd: 0, param: 0 };
      }
    }
    case 0x0F: // Set speed/tempo → STP 0x4F
      return { cmd: 0x4F, param: eff };
    case 0x10: // Set global volume → STP 0x07
      return { cmd: 0x07, param: Math.min(eff, 64) };
    default:
      return { cmd: 0, param: 0 };
  }
}

function encodeSTPCell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(4);

  out[0] = (cell.instrument ?? 0) & 0xFF;

  out[1] = gridNoteToStpByte(cell.note ?? 0);

  const { cmd, param } = reverseSTPEffect(cell.effTyp ?? 0, cell.eff ?? 0);
  out[2] = cmd & 0xFF;
  out[3] = param & 0xFF;

  applySTPByteExactCarriers(cell, out);

  return out;
}

/**
 * Byte-exact carrier restore. `convertSTPEffect` is many-to-one (e.g. STP 0x0C and
 * 0x07 decodes capped to 64; the auto slides 0x03-0x06 decode as plain slides; the speed case
 * decodes param>>4, dropping the low nibble). When decodeCell stashed the exact source
 * command/param in the invisible `cutoff`/`pan` carriers, reproduce bytes 2/3 verbatim.
 * Edited grid cells lack these carriers and keep the canonical derivation above.
 */
function applySTPByteExactCarriers(cell: TrackerCell, out: Uint8Array): void {
  if (cell.cutoff !== undefined && cell.pan !== undefined) {
    out[2] = cell.cutoff & 0xFF;
    out[3] = cell.pan & 0xFF;
  }
}

registerPatternEncoder('stp', () => encodeSTPCell);

export { encodeSTPCell };
