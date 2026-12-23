/**
 * DesireExporter.ts - save a Desire (DSR.*) song: the module it was loaded from with the grid's edits written into the bytes
 * of the voice tracks (desireGrid.applyDesireGridEdits). An edit changes bytes in place, so an unedited export is
 * byte-identical to the source. Edits a track has no byte for come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyDesireGridEdits } from '@/lib/import/formats/desireGrid';

export interface DesireExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportDesire(song: TrackerSong): Promise<DesireExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Desire export needs the module the song was loaded from');
  const res = applyDesireGridEdits(new Uint8Array(src), song.patterns, song.fileSubsongs?.current ?? 0);
  const name = (song.uadeEditableFileName ?? 'DSR.module').split('/').pop() ?? 'DSR.module';
  return { data: res.data, filename: name, warnings: res.warnings };
}
