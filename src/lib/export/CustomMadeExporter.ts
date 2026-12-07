/**
 * CustomMadeExporter.ts - save a Custom Made (cm.* / rk.* / *.cm) song: the module it was loaded from, with each edited grid cell's
 * note byte written where the parser's layout puts it (CustomMadeParser.ts effectPatches / getCellFileOffset). A note typed inside a
 * held note cuts that note and moves its track to the end of the file (insertCustomMadeNote, via layout.insertNote). Byte-exact where
 * nothing was edited. Keeps the loaded file name, so a prefix name (cm.<tune>) still opens as Custom Made.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchModuleByLayout } from './layoutPatch';

export interface CustomMadeExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportCustomMade(song: TrackerSong): Promise<CustomMadeExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Custom Made export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout) throw new Error('Custom Made export needs the pattern layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.cm').split('/').pop() ?? 'module.cm';
  const r = patchModuleByLayout(src, layout, song.patterns);
  return {
    data: r.bytes,
    filename: name,
    warnings: [
      ...(r.unplaced.length > 0
        ? [`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved (pattern:channel:row ${r.unplaced.slice(0, 8).map((u) => `${u.pattern}:${u.channel}:${u.row}`).join(', ')})`]
        : []),
      ...r.growRefused.map((g) => `pattern ${g.pattern} voice ${g.channel + 1} row ${g.row}: ${g.reason}; not saved`),
    ],
  };
}
