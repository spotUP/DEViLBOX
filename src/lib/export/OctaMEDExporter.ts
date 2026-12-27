/**
 * OctaMEDExporter.ts — Export TrackerSong as OctaMED MMD1 format
 *
 * Produces a valid MMD1 file supporting up to 64 channels (OctaMED extension
 * of the original 4-channel MED format).
 *
 * File layout (all big-endian):
 *   0x00: Magic "MMD1" (4 bytes)
 *   0x04: modLength (u32)
 *   0x08: songOffset (u32) → MMD0Song struct
 *   0x0C: reserved (u32)
 *   0x10: blockArrOffset (u32) → block pointer array
 *   0x14: reserved (u32)
 *   0x18: sampleArrOffset (u32) → sample pointer array (0 if no samples)
 *   0x1C: reserved (u32)
 *   0x20: expDataOffset (u32) → expansion data (0 if none)
 *   0x24-0x33: reserved (12 bytes)
 *
 * MMD0Song (788 bytes, written by medSong.ts):
 *   63 × 8 bytes: instrument headers (InstrHdr)
 *   2 bytes: numblocks
 *   2 bytes: songlen
 *   256 bytes: playseq
 *   2 bytes: deftempo
 *   1 byte: playtransp
 *   1 byte: flags
 *   1 byte: flags2
 *   1 byte: tempo2 (speed)
 *   16 bytes: trackvol
 *   1 byte: mastervol
 *   1 byte: numsamples
 *
 * MMD1 Block (variable):
 *   2 bytes: numtracks
 *   2 bytes: numlines (lines-1)
 *   4 bytes: blockinfo offset (0)
 *   data: numlines × numtracks × 4 bytes per cell
 *
 * Reference: MEDParser.ts (OctaMED/MED parser), medSong.ts (cell encoding)
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import { withInstrumentSlots } from './instrumentSlots';
import { MED_SONG_SIZE, medCellWriter, medSamples, medSamplesSize, writeMedSamples, writeMedSong } from './medSong';

// ── Result type ─────────────────────────────────────────────────────────────

export interface OctaMEDExportResult {
  data: Blob;
  filename: string;
  warnings: string[];
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function writeU16BE(view: DataView, off: number, val: number): void {
  view.setUint16(off, val, false);
}
function writeU32BE(view: DataView, off: number, val: number): void {
  view.setUint32(off, val, false);
}

// ── Main export function ────────────────────────────────────────────────────

export async function exportOctaMED(
  song: TrackerSong,
): Promise<OctaMEDExportResult> {
  song = withInstrumentSlots(song);
  const warnings: string[] = [];

  const nChannels = Math.min(64, Math.max(1, song.numChannels));
  const nBlocks   = Math.max(1, song.patterns.length);

  if (song.numChannels > 64) {
    warnings.push(`OctaMED supports max 64 channels; ${song.numChannels - 64} will be truncated.`);
  }
  if (song.instruments.length > 63) {
    warnings.push(`OctaMED supports max 63 instruments; ${song.instruments.length - 63} will be dropped.`);
  }

  const samples = medSamples(song.instruments.slice(0, 63));

  // ── Calculate offsets ─────────────────────────────────────────────────
  const HEADER_SIZE   = 52;
  const BLOCK_PTRS    = nBlocks * 4;

  // MMD1 blocks: 8-byte header + nChannels × (nLines) × 4 bytes
  const BYTES_PER_CELL = 4;
  const blockSizes = song.patterns.map(p => {
    const lines = p.length;
    return 8 + lines * nChannels * BYTES_PER_CELL;
  });
  const totalBlockBytes = blockSizes.reduce((a, b) => a + b, 0);

  const songOffset    = HEADER_SIZE;
  const blockPtrOff   = songOffset + MED_SONG_SIZE;
  const blockDataOff  = blockPtrOff + BLOCK_PTRS;
  // The pointers behind it are 32-bit words: keep them on an even place.
  const sampleArrOff = (blockDataOff + totalBlockBytes + 1) & ~1;
  const totalSize = sampleArrOff + medSamplesSize(samples);

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);

  // ── Write MMD1 header ───────────────────────────────────────────────────
  output[0] = 0x4D; output[1] = 0x4D; output[2] = 0x44; output[3] = 0x31; // "MMD1"
  writeU32BE(view, 4, totalSize);
  writeU32BE(view, 8, songOffset);
  writeU32BE(view, 16, blockPtrOff);
  writeU32BE(view, 24, sampleArrOff);   // → sample pointer array

  writeMedSong(view, songOffset, song, samples);

  // ── Write block pointer array ──────────────────────────────────────────
  let blockOff = blockDataOff;
  for (let i = 0; i < nBlocks; i++) {
    writeU32BE(view, blockPtrOff + i * 4, blockOff);
    blockOff += blockSizes[i];
  }

  // ── Write block data (MMD1 format) ─────────────────────────────────────
  let bpos = blockDataOff;
  const medCell = medCellWriter('MMD1', warnings);
  for (const [p, pattern] of song.patterns.entries()) {
    const nLines = pattern.length;
    writeU16BE(view, bpos, nChannels);
    writeU16BE(view, bpos + 2, nLines - 1);  // MED stores numlines - 1
    writeU32BE(view, bpos + 4, 0);            // blockinfo offset (none)
    bpos += 8;

    for (let row = 0; row < nLines; row++) {
      for (let ch = 0; ch < nChannels; ch++) {
        const { note, instrument, command, param } = medCell(pattern.channels[ch]?.rows[row], `pattern ${p}, row ${row}, channel ${ch + 1}`);
        output.set([note, instrument, command, param], bpos);
        bpos += BYTES_PER_CELL;
      }
    }
  }

  writeMedSamples(view, sampleArrOff, samples);

  // ── Build result ───────────────────────────────────────────────────────
  const baseName = (song.name || 'untitled').replace(/[^\w\s.-]/g, '').trim();
  const filename = baseName.endsWith('.med') ? baseName : `${baseName}.med`;

  return {
    data: new Blob([output], { type: 'application/octet-stream' }),
    filename,
    warnings,
  };
}
