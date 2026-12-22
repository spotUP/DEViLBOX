/**
 * MarkIIExporter.ts - save a Mark II song: the module it was loaded from with the grid's edits written into the steps of
 * its sequences (markIIEdits.applyMarkIIGridEdits). Same length, byte-identical where nothing was edited. Edits a step has
 * no place for come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyMarkIIGridEdits } from '@/lib/import/formats/markIIEdits';

export interface MarkIIExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportMarkII(song: TrackerSong): Promise<MarkIIExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Mark II export needs the module the song was loaded from');
  const res = applyMarkIIGridEdits(new Uint8Array(src), song.patterns);
  const name = (song.uadeEditableFileName ?? 'module.mk2').split('/').pop() ?? 'module.mk2';
  return { data: res.data, filename: name, warnings: res.warnings };
}
