/**
 * AshleyHoggExporter.ts - save an old-family Ashley Hogg song: the module it was loaded from, with each edited grid note
 * written into the note byte of the event that played it (applyAshleyHoggGridEdits, AshleyHoggOldGrid.ts). Same length,
 * byte-exact where nothing was edited; every edit the format cannot store is a warning, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyAshleyHoggGridEdits } from '@/lib/import/formats/AshleyHoggOldGrid';

export interface AshleyHoggExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportAshleyHogg(song: TrackerSong): Promise<AshleyHoggExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Ashley Hogg export needs the module the song was loaded from');
  if (song.uadeVariableLayout?.formatId !== 'ashleyHogg') throw new Error('Ashley Hogg export needs the layout the song was loaded with');
  const filename = (song.uadeEditableFileName ?? 'ash.module').split('/').pop() ?? 'ash.module';
  const { data, warnings } = applyAshleyHoggGridEdits(new Uint8Array(src), song.patterns);
  return { data, filename, warnings };
}
