/**
 * DtlExporter.ts - write a Drum Traker (.dtl) song back. dtl-wasm (dtl_encode) writes the grid notes
 * and tempo over the header of the file the song was loaded from (dtlFileData), so an unedited song
 * exports byte-identical. Patterns are written in song-position order (a .dtl has no order list).
 * shortcut: a cell's instrument is not written (each .dtl track has one fixed sound); upgrade if
 * per-cell instrument changes must survive export.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { getDtlModule, DTL_CHANNELS, DTL_ROWS } from '@lib/import/formats/DtlParser';

export interface DtlExportResult { data: Blob; filename: string; warnings: string[] }

export async function exportDtl(song: TrackerSong): Promise<DtlExportResult> {
  const src = song.dtlFileData;
  if (!src) throw new Error('Drum Traker export needs the .dtl the song was loaded from');
  const warnings: string[] = [];
  const order = song.songPositions.length ? song.songPositions : song.patterns.map((_, p) => p);
  const grid = new Int32Array(order.length * DTL_ROWS * DTL_CHANNELS);
  order.forEach((pi, p) => song.patterns[pi]?.channels.slice(0, DTL_CHANNELS).forEach((channel, ch) => {
    channel.rows.slice(0, DTL_ROWS).forEach((cell, r) => {
      if (cell.note > 0 && cell.note < 97) grid[(p * DTL_ROWS + r) * DTL_CHANNELS + ch] = cell.note;
    });
  }));
  const m = await getDtlModule();
  const bytes = new Uint8Array(src);
  const outLen = 0xD1 + order.length * 256;
  const pSong = m._malloc(bytes.length), pGrid = m._malloc(grid.byteLength), pDst = m._malloc(outLen);
  try {
    m.HEAPU8.set(bytes, pSong);
    m.HEAP32.set(grid, pGrid >> 2);
    // dtl_encode turns speed and BPM back into the tempo word (ticks of one 166-byte chunk per step).
    const n = m._dtl_encode(pSong, bytes.length, pGrid, order.length, song.initialSpeed, Math.round(song.initialBPM), pDst);
    if (n < 0) throw new Error('Drum Traker export: the source .dtl did not decode');
    const data = m.HEAPU8.slice(pDst, pDst + n);
    const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
    return { data: new Blob([data.buffer as ArrayBuffer], { type: 'application/octet-stream' }), filename: `${base}.dtl`, warnings };
  } finally {
    m._free(pSong); m._free(pGrid); m._free(pDst);
  }
}
