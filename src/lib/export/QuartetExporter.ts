/**
 * QuartetExporter.ts - save a Quartet PSG (.sqt) or Quartet ST (.4v / qts.*) song: the module it was loaded from with the
 * grid's edits written over the bytes they were read from, so an unedited export is byte-identical to the source.
 * PSG: note edits only (quartetPsgGrid.applyQuartetGridEdits). ST: every cell, through the layout a live edit uses
 * (quartetStGrid.quartetStLayout). Edits the stream has no place for come back as warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyQuartetGridEdits } from '@/lib/import/formats/quartetPsgGrid';
import { editedCells } from '@/lib/song/gridBaseline';
import { patchModuleByLayout } from './layoutPatch';

export interface QuartetExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportQuartet(song: TrackerSong): Promise<QuartetExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Quartet export needs the module the song was loaded from');
  const name = (song.uadeEditableFileName ?? 'module.sqt').split('/').pop() ?? 'module.sqt';
  if (/\.4v$|^qts\./i.test(name)) {
    const layout = song.uadePatternLayout;
    if (!layout?.effectPatches) throw new Error('Quartet ST export needs the pattern layout the song was loaded with');
    const warnings: string[] = [];
    for (const { pattern, row, channel, cell } of editedCells(song.patterns)) {
      const refusal = layout.effectPatches(pattern, row, channel, cell).refusal;
      if (refusal) warnings.push(`Quartet ST voice ${channel + 1}, pattern ${pattern}, row ${row}: ${refusal}; it is not written`);
    }
    return { data: patchModuleByLayout(src, layout, song.patterns).bytes, filename: name, warnings };
  }
  if (!/\.sqt$|^sqt\./i.test(name)) return { data: new Uint8Array(src), filename: name, warnings: ['only Quartet PSG (.sqt) and Quartet ST (.4v / qts.*) note edits are written; the module is saved unchanged'] };
  const res = applyQuartetGridEdits(new Uint8Array(src), song.patterns, song.fileSubsongs?.current ?? 0);
  return { data: res.data, filename: name, warnings: res.warnings };
}
