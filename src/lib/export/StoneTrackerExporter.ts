/**
 * StoneTrackerExporter.ts - save a StoneTracker (.spm) song: the module it was loaded from, with each edited note written where the
 * parser's layout puts it (the first byte of the note word of that row in its track pattern: note 1-36, bit 7 = end of row kept).
 * A changed sample or shown effect is written in its word. An effect on a row with no effect word for it, or a note 1-36 on a
 * row with no note word, gets a new word (the module grows; header offsets move). A note outside 1-36 keeps the stored note. A track
 * pattern is shared by every position that plays it, so an edit shows wherever it is played. The .sps sample bank is not changed.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchModuleByLayout } from './layoutPatch';

export interface StoneTrackerExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportStoneTracker(song: TrackerSong): Promise<StoneTrackerExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('StoneTracker export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout) throw new Error('StoneTracker export needs the pattern layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.spm').split('/').pop() ?? 'module.spm';
  // The layout grows the module for a field a row has no word for (growCell, run by patchModuleByLayout): the same bytes the next play loads.
  const r = patchModuleByLayout(src, layout, song.patterns);
  const warnings = r.unplaced.length > 0 ? [`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved`] : [];
  for (const g of r.growRefused) warnings.push(`position ${g.pattern} row ${g.row} track ${g.channel + 1}: ${g.reason}`);
  return { data: r.bytes, filename: name, warnings };
}
