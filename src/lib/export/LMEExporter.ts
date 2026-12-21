/**
 * LMEExporter.ts - save a Leggless Music Editor (.lme) song: the module it was loaded from, with each edited
 * grid cell's note and instrument words written where the parser's layout puts them (LMEParser.ts). Byte-exact where nothing
 * was edited; an instrument typed on an event without one adds a word, so the module grows by 2 bytes. Edits the module has
 * no place for come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchModuleByLayout } from './layoutPatch';

export interface LMEExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportLME(song: TrackerSong): Promise<LMEExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('LME export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout) throw new Error('LME export needs the pattern layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.lme').split('/').pop() ?? 'module.lme';
  const r = patchModuleByLayout(src, layout, song.patterns);
  const warnings = r.unplaced.length > 0 ? [`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved`] : [];
  for (const g of r.growRefused) warnings.push(`pattern ${g.pattern} row ${g.row} voice ${g.channel + 1}: instrument not saved, ${g.reason}`);
  return { data: r.bytes, filename: name, warnings };
}
