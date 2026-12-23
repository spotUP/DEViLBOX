/**
 * JesperOlsenExporter.ts - save a Jesper Olsen song: the module it was loaded from, with the edited cells written over
 * their own bytes (patchModuleByLayout with the layout of jesperOlsenCells.ts, the one a live edit uses). An unedited
 * export is byte-identical to the source. An edit the stored row has no byte for comes back as a warning.
 */
import { editedCells } from '@/lib/song/gridBaseline';
import { patchModuleByLayout } from './layoutPatch';
import type { TrackerSong } from '@/engine/TrackerReplayer';

export interface JesperOlsenExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportJesperOlsen(song: TrackerSong): Promise<JesperOlsenExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Jesper Olsen export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout?.effectPatches) throw new Error('Jesper Olsen export needs the pattern layout the song was loaded with');
  const warnings: string[] = [];
  for (const { pattern, row, channel, cell } of editedCells(song.patterns) ?? []) {
    const refusal = layout.effectPatches(pattern, row, channel, cell).refusal;
    if (refusal) warnings.push(`Jesper Olsen voice ${channel + 1}, pattern ${pattern}, row ${row}: ${refusal}; it is not written`);
  }
  const name = (song.uadeEditableFileName ?? 'module.jo').split('/').pop() ?? 'module.jo';
  return { data: patchModuleByLayout(src, layout, song.patterns).bytes, filename: name, warnings };
}
