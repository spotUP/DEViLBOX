/**
 * PTMEncoder — Variable-length encoder for PolyTracker (.ptm) pattern data.
 *
 * PTM uses RLE-compressed pattern encoding:
 *   b == 0          → end of row
 *   b & 0x1F        → channel index
 *   b & 0x20        → note + instrument follow (2 bytes)
 *   b & 0x40        → command + param follow (2 bytes)
 *   b & 0x80        → volume byte follows (1 byte)
 *
 * Note encoding: raw note 1-120 = grid pitch + 12 (OpenMPT's note number); 254 = note cut (XM 97)
 * Effects: standard MOD/XM effects 0x00-0x0F (same numbering), 0x10 global volume, 0x11 retrig
 */

import { noteValueToPitch } from '@/lib/tracker/noteValue';
import type { TrackerCell } from '@/types';
import type { VariableLengthEncoder } from '../UADEPatternEncoder';
import { registerVariableEncoder } from '../UADEPatternEncoder';

const XM_NOTE_CUT = 97;

/** The file's note byte of a grid note, 0 when the grid value plays none. */
export function ptmRawNote(note: number): number {
  const pitch = noteValueToPitch(note);
  return pitch === null ? 0 : pitch + 12;
}

/** The file's volume byte of a grid volume column (0x10-0x50), null when the column sets no volume. */
export function ptmRawVolume(volume: number): number | null {
  return volume >= 0x10 && volume <= 0x50 ? volume - 0x10 : null;
}

/** The file's command and parameter of a grid effect, null when the file has none for it. */
export function ptmRawEffect(effTyp: number, eff: number): [number, number] | null {
  if (effTyp === 0 && eff === 0) return null;
  // 0x53: E8x in songs saved before 2026-12-23.
  if ((effTyp === 0x0E || effTyp === 0x53) && (eff & 0xF0) === 0x80) return [0x08, ((eff & 0x0F) + 1) << 3];
  if (effTyp <= 0x10) return [effTyp, eff & 0xFF];
  return effTyp === 0x1B ? [0x11, eff & 0xFF] : null;
}

export const ptmEncoder: VariableLengthEncoder = {
  formatId: 'ptm',
  // The file interleaves all channels per row: one channel's rows are never the whole block (the exporter writes edits).
  canEncode: () => false,

  /**
   * Encode rows for a single channel in PTM packed format.
   */
  encodePattern(rows: TrackerCell[], channel: number): Uint8Array {
    const buf: number[] = [];

    for (let row = 0; row < rows.length; row++) {
      const cell = rows[row];
      const note = cell.note ?? 0;
      const instr = cell.instrument ?? 0;
      const vol = ptmRawVolume(cell.volume ?? 0);
      const fx = ptmRawEffect(cell.effTyp ?? 0, cell.eff ?? 0);

      const hasNote = note !== 0 || instr !== 0;

      if (hasNote || fx || vol !== null) {
        let flag = channel & 0x1F;
        if (hasNote) flag |= 0x20;
        if (fx) flag |= 0x40;
        if (vol !== null) flag |= 0x80;

        buf.push(flag);

        if (hasNote) {
          // Note: grid pitch + 12 → raw 1-120; XM 97 → 254 (note cut)
          let rawNote = 0;
          if (note === XM_NOTE_CUT) {
            rawNote = 254;
          } else {
            rawNote = ptmRawNote(note);
          }
          buf.push(rawNote);
          buf.push(instr & 0xFF);
        }

        if (fx) buf.push(...fx);
        if (vol !== null) buf.push(vol);
      }

      // End of row marker
      buf.push(0x00);
    }

    return new Uint8Array(buf);
  },
};

registerVariableEncoder(ptmEncoder);
