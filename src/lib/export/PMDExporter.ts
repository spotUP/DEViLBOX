/**
 * PMDExporter.ts - write a PMD (.m) song back to its own file.
 *
 * The file the song plays (pmdFileData) gets every grid note that differs from the byte it shows written in
 * (PMDGrid.ts); every other byte is carried, so an unedited song exports byte-identical. An edit the file has no
 * byte for is a warning, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyPmdGridEdits } from '@lib/import/formats/PMDGrid';

export interface PmdExportResult { data: Blob; filename: string; warnings: string[] }

export async function exportPmd(song: TrackerSong): Promise<PmdExportResult> {
  const src = song.pmdFileData;
  if (!src) throw new Error('PMD export needs the module the song was loaded from');
  const { data, warnings } = applyPmdGridEdits(new Uint8Array(src), song.patterns);
  const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  return {
    data: new Blob([data.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' }),
    filename: `${base}.m`,
    warnings,
  };
}
