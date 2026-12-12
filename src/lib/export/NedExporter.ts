/**
 * NedExporter.ts - write a NerdTracker II (.ned) song back to its own file.
 *
 * The .ned the song was loaded from (nedFileData) gets the edited Furnace grid (furnaceNative) encoded into it by the
 * C++ writer nedSaveSong (furnace-fileops-wasm/src/nedToFur.cpp): only cells that differ from the file's own import
 * are re-encoded, so an unedited song exports byte-identical. Cells NerdTracker cannot store come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { saveNedFileWasm } from '@lib/import/wasm/FurnaceFileOps';

export interface NedExportResult { data: Uint8Array; filename: string; warnings: string[] }

export async function exportNed(song: TrackerSong): Promise<NedExportResult> {
  if (!song.nedFileData || !song.furnaceNative) throw new Error('NerdTracker II export needs the .ned the song was loaded from');
  const { bytes, warnings } = await saveNedFileWasm(new Uint8Array(song.nedFileData), song.furnaceNative);
  const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data: bytes, filename: `${base}.ned`, warnings };
}
