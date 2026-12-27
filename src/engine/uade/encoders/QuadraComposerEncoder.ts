/**
 * QuadraComposerEncoder — Encodes TrackerCell back to Quadra Composer (.qc) format.
 *
 * Cell encoding (4 bytes):
 *   byte[0]: instrument (1-based; 0 = no instrument)
 *   byte[1]: note (0-35 = C-1 to B-3; >35 = no note)
 *   byte[2]: effect type (low nibble only)
 *   byte[3]: effect parameter
 *
 * Note mapping: XM note 13-48 → QC note 0-35 (the parser's `note + 13`)
 * Effect: mostly direct ProTracker; vibrato depth halved, sample offset halved
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder, fourBitEffect } from '../UADEPatternEncoder';

function encodeQCCell(cell: TrackerCell): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;

  // Byte 0: instrument
  out[0] = (cell.instrument ?? 0) & 0xFF;

  // Byte 1: note (XM 13 = C-1 → QC 0, the inverse of the parser's `note + 13`)
  if (note >= 13 && note <= 48) {
    out[1] = note - 13;
  } else {
    out[1] = 0xFF; // no note
  }

  // Byte 2: effect type (low nibble)
  const { effTyp, eff: gridEff } = fourBitEffect(cell);
  let eff = gridEff;

  // Reverse parser adjustments
  if (effTyp === 0x04 && eff > 0) {
    // Vibrato: parser doubled the depth, so halve it
    const speed = (eff >> 4) & 0x0F;
    const depth = Math.min(0x0F, Math.floor((eff & 0x0F) / 2));
    eff = (speed << 4) | depth;
  }
  if (effTyp === 0x09 && eff > 0) {
    // Sample offset: parser doubled, so halve
    eff = Math.floor(eff / 2);
  }

  out[2] = effTyp;
  out[3] = eff & 0xFF;

  // Byte-exact carrier restore. The XM view double-rounds vibrato/offset, masks b2's high
  // nibble, forces the empty-note byte to 0xFF, and the note derivation does not invert
  // decodeCell — so it is lossy. decodeCell stashes the exact source bytes in the invisible
  // period/pan/cutoff carriers (fields the QC grid loop never sets); reproduce all 4 bytes
  // verbatim. Edited grid cells lack the carriers and keep the derivation above.
  if (cell.period !== undefined && cell.pan !== undefined && cell.cutoff !== undefined) {
    out[0] = (cell.period >> 8) & 0xFF;
    out[1] = cell.period & 0xFF;
    out[2] = cell.pan & 0xFF;
    out[3] = cell.cutoff & 0xFF;
  }

  return out;
}

registerPatternEncoder('quadraComposer', () => encodeQCCell);

/**
 * The fields qc_set_cell takes (sample, note, effect, effect_arg) for a grid cell: the same four bytes the file holds,
 * so a live edit and the saved module agree. The note is the signed byte (0-35, -1 for none).
 */
export function qcLiveCellFields(cell: Pick<TrackerCell, 'note' | 'instrument' | 'effTyp' | 'eff'>): { sample: number; note: number; effect: number; effectArg: number } {
  const b = encodeQCCell({ note: cell.note, instrument: cell.instrument, volume: 0, effTyp: cell.effTyp, eff: cell.eff, effTyp2: 0, eff2: 0 });
  return { sample: b[0], note: (b[1] << 24) >> 24, effect: b[2], effectArg: b[3] };
}

export { encodeQCCell };
