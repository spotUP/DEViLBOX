/**
 * HippelCoSoEncoder.ts — Variable-length encoder for Jochen Hippel CoSo patterns.
 *
 * CoSo pattern format (per-channel byte stream):
 *   -1 (0xFF signed):      end of pattern
 *   -2/-3 (0xFE/0xFD):     repeat/loop command + 1 param byte (2 bytes total)
 *   0-83:                   note byte, followed by info byte:
 *                           info & 0x1F = volseq (instrument) index
 *                           info bits 5-7: if non-zero, extra infoPrev byte follows
 *
 * Parser reference: HippelCoSoParser.ts lines 410-455
 */

import type { TrackerCell } from '@/types';
import type { VariableLengthEncoder } from '../UADEPatternEncoder';
import { registerVariableEncoder } from '../UADEPatternEncoder';

export const hippelCoSoEncoder: VariableLengthEncoder = {
  formatId: 'hippelCoSo',

  // A display grid holds no carriers, and CoSo has no byte for an empty row: only the block's own rows can be packed.
  canEncode: (rows) => rows.some((cell) => cell.cutoff !== undefined),

  encodePattern(rows: TrackerCell[]): Uint8Array {
    const buf: number[] = [];

    // Rows decoded by HippelCoSoParser.decodeCoSoBlock carry each command's exact source bytes (cutoff=len, period=b0,
    // pan=b1, resonance=b2), the 0xFF terminator included. Grid edits export through buildCoSoFile.
    for (const cell of rows) {
      if (cell.cutoff === undefined) continue; // padding: emits nothing
      buf.push(cell.period ?? 0);
      if (cell.cutoff >= 2) buf.push(cell.pan ?? 0);
      if (cell.cutoff >= 3) buf.push(cell.resonance ?? 0);
    }
    return new Uint8Array(buf);
  },
};

registerVariableEncoder(hippelCoSoEncoder);
