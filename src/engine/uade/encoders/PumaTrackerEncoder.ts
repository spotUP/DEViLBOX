/**
 * PumaTrackerEncoder.ts — Variable-length encoder for PumaTracker pattern data.
 *
 * A track is a list of 4-byte entries [noteX2, instrEffect, param, duration]; the grid shows an entry on its first row and
 * leaves the rest of its rows empty (pumaTrackerTrack.ts). Effect types (bits 7-5): 2 = porta down (2xx), 3 = porta up
 * (1xx), 1 = volume (Cxx).
 */

import type { TrackerCell } from '@/types';
import type { VariableLengthEncoder } from '../UADEPatternEncoder';
import { registerVariableEncoder } from '../UADEPatternEncoder';
import { pumaEncodeTrack, pumaGridToNote, type PumaRow } from '@/lib/import/formats/pumaTrackerTrack';

/** Convert a grid effect to PumaTracker 3-bit effect + param. */
function xmEffectToPuma(effTyp: number, eff: number): [number, number] {
  switch (effTyp) {
    case 0x0C: return [1, Math.min(eff, 64)];  // Set volume
    case 0x02: return [2, eff];                  // Pitch slide down
    case 0x01: return [3, eff];                  // Pitch slide up
    default:   return [0, 0];                    // No effect
  }
}

function cellToEntry(cell: TrackerCell): PumaRow {
  const noteX2 = pumaGridToNote(cell.note) ?? 0;
  // Fxx is the order's speed; the entry's effect is then in the second column (PumaTrackerParser).
  const [eff, param] = cell.effTyp === 0x0F ? xmEffectToPuma(cell.effTyp2 ?? 0, cell.eff2 ?? 0) : xmEffectToPuma(cell.effTyp, cell.eff);
  const instrEffect = ((eff & 0x07) << 5) | (cell.instrument & 0x1F);
  return { noteX2, instrEffect, param };
}

export const pumaTrackerEncoder: VariableLengthEncoder = {
  formatId: 'pumaTracker',
  // A display note's byte depends on the wave its instrument plays there (layout.waveShift), which only the exporter knows.
  canEncode: (rows) => rows.some((cell) => cell.cutoff !== undefined),

  encodePattern(rows: TrackerCell[]): Uint8Array {
    if (rows.length === 0) return new Uint8Array(0);

    // Carrier path (byte-exact): rows produced by PumaTrackerParser's blockRows
    // are per-byte carriers of the real RLE pattern block (cutoff=1, period=byte).
    // The on-disk RLE grouping is not recoverable from the expanded display grid,
    // so concatenating the carrier bytes reproduces the block verbatim. The
    // editable display grid stays carrier-less and re-derives RLE below.
    if (rows.some(c => c.cutoff !== undefined)) {
      const carried: number[] = [];
      for (const cell of rows) {
        if (cell.cutoff === undefined) continue; // padding — emits nothing
        carried.push((cell.period ?? 0) & 0xFF);
      }
      return new Uint8Array(carried);
    }

    return pumaEncodeTrack(rows.map(cellToEntry));
  },
};

registerVariableEncoder(pumaTrackerEncoder);
