/**
 * SCUMMExporter.ts - save a SCUMM song: the module it was loaded from with the grid's notes changed, removed or added
 * (applyScummGridEdits, SCUMMGrid.ts). Byte-exact where nothing was edited; an event list that grew moves to the file
 * end; an edit the module cannot store is a warning, not written.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyScummGridEdits } from '@/lib/import/formats/SCUMMGrid';

export interface SCUMMExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportSCUMM(song: TrackerSong): Promise<SCUMMExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('SCUMM export needs the module the song was loaded from');
  if (song.uadeVariableLayout?.formatId !== 'scumm') throw new Error('SCUMM export needs the layout the song was loaded with');
  const filename = (song.uadeEditableFileName ?? 'module.scumm').split('/').pop() ?? 'module.scumm';
  const { data, warnings } = applyScummGridEdits(new Uint8Array(src), song.patterns);
  return { data, filename, warnings };
}
