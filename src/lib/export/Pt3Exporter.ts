/**
 * Pt3Exporter.ts - write a ProTracker 3 (.pt3) song back to its own module.
 *
 * The module the song was loaded from (zxtuneFileData) gets the whole grid encoded into it (writePt3Edits: the C++
 * Pt3Edit encoder, same as the live edit path): channels whose cells changed (notes, samples, ornaments, volumes,
 * effects) are re-encoded, every other byte is carried, so an unedited song exports byte-identical. Cells PT3 has no
 * form for are reported as a warning.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { LiveCellEdit } from '@/engine/replayer/liveCellEdits';
import { writePt3Edits } from '@/engine/pt3/pt3ModuleEdits';

export interface Pt3ExportResult { data: Uint8Array; filename: string; warnings: string[] }

export async function exportPt3(song: TrackerSong): Promise<Pt3ExportResult> {
  if (!song.zxtuneFileData) throw new Error('PT3 export needs the module the song was loaded from');
  const file = new Uint8Array(song.zxtuneFileData);
  const edits: LiveCellEdit[] = [];
  song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
    edits.push({ pattern: p, row, channel: ch, cell });
  })));
  const { bytes: data, lossy } = await writePt3Edits(song, file, edits);
  const base = (song.name || 'untitled').replace(/ \[PT3\]$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data, filename: `${base}.pt3`, warnings: lossy > 0 ? [`${lossy} cell(s) have no ProTracker 3 form (effect or note PT3 cannot store) and were left out`] : [] };
}
