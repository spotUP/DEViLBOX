/**
 * PaulRobothamExporter.ts - save a Paul Robotham song: the module it was loaded from with the grid's edits written
 * into the bytes of the voice command streams (paulRobothamGrid.applyPRGridEdits). An edit changes bytes in place, so the
 * streams keep their length and an unedited export is byte-identical to the source. Edits a stream has no byte for
 * come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyPRGridEdits } from '@/lib/import/formats/paulRobothamGrid';

export interface PaulRobothamExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportPaulRobotham(song: TrackerSong): Promise<PaulRobothamExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Paul Robotham export needs the module the song was loaded from');
  const res = applyPRGridEdits(new Uint8Array(src), song.patterns);
  const name = (song.uadeEditableFileName ?? 'module.dat').split('/').pop() ?? 'module.dat';
  return { data: res.data, filename: name, warnings: res.warnings };
}
