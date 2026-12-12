/**
 * Pt3Exporter.ts - write a ProTracker 3 (.pt3) song back to its own module.
 *
 * The module the song was loaded from (zxtuneFileData) gets every grid cell whose note / sample / ornament byte
 * plays something else written in place (writePt3Edits: the C++ Pt3Edit encoder, the module's own note table); every
 * other byte is carried, so an unedited song exports byte-identical. Volumes and effects are not written (adding a
 * byte would shift the module), same as the live edit path.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { LiveCellEdit } from '@/engine/replayer/liveCellEdits';
import { writePt3Edits } from '@/engine/pt3/pt3ModuleEdits';

export interface Pt3ExportResult { data: Uint8Array; filename: string; warnings: string[] }

export async function exportPt3(song: TrackerSong): Promise<Pt3ExportResult> {
  if (!song.zxtuneFileData) throw new Error('PT3 export needs the module the song was loaded from');
  const data = new Uint8Array(song.zxtuneFileData.slice(0));
  const edits: LiveCellEdit[] = [];
  song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
    edits.push({ pattern: p, row, channel: ch, cell });
  })));
  await writePt3Edits(song, data, edits);
  const base = (song.name || 'untitled').replace(/ \[PT3\]$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data, filename: `${base}.pt3`, warnings: [] };
}
