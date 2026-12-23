/**
 * SeanConnollyExporter.ts - save a Sean Connolly v2 song: the module it was loaded from with the grid's notes changed,
 * removed or added (applySeanConnollyGridEdits, SeanConnollyGrid.ts). Byte-exact where nothing was edited; a pattern that
 * takes a note inside a sounding one moves to the file end; an edit the module cannot store is a warning, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applySeanConnollyGridEdits } from '@/lib/import/formats/SeanConnollyGrid';

export interface SeanConnollyExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportSeanConnolly(song: TrackerSong): Promise<SeanConnollyExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Sean Connolly export needs the module the song was loaded from');
  if (song.uadeVariableLayout?.formatId !== 'seanConnolly') throw new Error('Sean Connolly export needs the layout the song was loaded with');
  const filename = (song.uadeEditableFileName ?? 'module.scn').split('/').pop() ?? 'module.scn';
  const { data, warnings } = applySeanConnollyGridEdits(new Uint8Array(src), song.patterns, song.fileSubsongs?.current ?? 0);
  return { data, filename, warnings };
}
