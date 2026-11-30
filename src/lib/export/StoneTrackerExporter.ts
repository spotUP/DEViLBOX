/**
 * StoneTrackerExporter.ts - save a StoneTracker (.spm) song: the module it was loaded from, with each edited note written where the
 * parser's layout puts it (the first byte of the note word of that row in its track pattern: note 1-36, bit 7 = end of row kept).
 * A changed sample or shown effect is written in its word. An effect on a row with no effect word for it gets a new word
 * (the module grows; header offsets move). A note typed on a row that has no note word, or outside notes 1-36, comes back as a
 * warning or keeps the stored note. A track
 * pattern is shared by every position that plays it, so an edit shows wherever it is played. The .sps sample bank is not changed.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchModuleByLayout } from './layoutPatch';
import { editedCells } from '@/lib/song/gridBaseline';
import { parseStoneTrackerFile } from '@/lib/import/formats/StoneTrackerParser';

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
  const r = patchModuleByLayout(src, layout, song.patterns);
  const warnings = r.unplaced.length > 0 ? [`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved`] : [];
  // Effects the rows have no effect word for: words are put in (growCell). Each insertion moves what follows it, so the
  // module is parsed again after every one.
  let module = r.bytes;
  let fresh = layout;
  for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
    const next = fresh.growCell?.(module, pattern, row, channel, cell);
    if (typeof next === 'string') { warnings.push(`position ${pattern} row ${row} track ${channel + 1}: ${next}`); continue; }
    if (!next || next === module) continue;
    module = next;
    fresh = parseStoneTrackerFile(module, name, song.stoneTrackerSampleData).uadePatternLayout ?? layout;
  }
  return { data: module, filename: name, warnings };
}
