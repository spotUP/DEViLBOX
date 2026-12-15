/**
 * Voices8Exporter.ts - write an 8 Voices (Shining 1989) song back to its own file.
 *
 * Every grid edit is written into the song file as it is made (voices8ModuleEdits, C++
 * voices8_encode_cell), so the file the song plays (voices8FileData) is the export; an unedited
 * song exports byte-identical.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';

export interface Voices8ExportResult { data: Blob; filename: string; warnings: string[] }

export async function exportVoices8(song: TrackerSong): Promise<Voices8ExportResult> {
  const src = song.voices8FileData;
  if (!src) throw new Error('8 Voices export needs the song file it was loaded from');
  const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data: new Blob([src.slice(0)], { type: 'application/octet-stream' }), filename: base, warnings: [] };
}
