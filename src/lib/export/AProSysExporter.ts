/**
 * AProSysExporter.ts - save an AProSys song: the module it was loaded from, with each edited grid
 * cell's bytes written where the parser's layout puts it (AProSysParser.ts getCellFileOffset / encodeAProSysCell). The
 * instruments' edited bytes are written too. Same length, and byte-exact where nothing was edited. Notes typed on rows the module has no place for come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { writeAProSysInstruments } from '@/lib/import/formats/AProSysParser';
import { patchModuleByLayout } from './layoutPatch';

export interface AProSysExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportAProSys(song: TrackerSong): Promise<AProSysExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('AProSys export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout) throw new Error('AProSys export needs the pattern layout the song was loaded with');
  // The engine's name has the format first (aps.cliffs). A browser numbers a second download "aps (1).cliffs", which no
  // file rule knows as AProSys; "cliffs (1).aps" opens.
  const name = (song.uadeEditableFileName ?? 'module.aps').split('/').pop()!.replace(/^aps\.(.+?)(\.aps)?$/i, '$1.aps');
  const r = patchModuleByLayout(src, layout, song.patterns);
  writeAProSysInstruments(new Uint8Array(src), r.bytes, song.instruments);
  return {
    data: r.bytes,
    filename: name,
    warnings: r.unplaced.length > 0
      ? [`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved`]
      : [],
  };
}
