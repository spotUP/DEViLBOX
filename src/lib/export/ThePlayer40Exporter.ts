/**
 * ThePlayer40Exporter.ts - save a The Player 4.0A (.p40a) song: the module it was loaded from with the grid written
 * in by the C++ codec (thePlayer40Codec.ts). Unedited tracks keep their bytes, so an unedited song is byte-identical;
 * an edited track is appended at the file end and repointed. Cells the format cannot hold come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyThePlayer40GridEdits, loadP40aCodec } from '@lib/import/formats/thePlayer40Codec';

export interface ThePlayer40ExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportThePlayer40(song: TrackerSong): Promise<ThePlayer40ExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('The Player 4.0A export needs the module the song was loaded from');
  const name = (song.uadeEditableFileName ?? 'module.p40a').split('/').pop() ?? 'module.p40a';
  await loadP40aCodec();
  const r = applyThePlayer40GridEdits(new Uint8Array(src), song.patterns);
  return { data: r.data, filename: name, warnings: r.warnings };
}
