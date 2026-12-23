/**
 * SilmarilsExporter.ts - save a Silmarils (.mok) song: the module it was loaded from, with each edited grid
 * cell's note byte written where the parser's layout puts it (SilmarilsParser.ts), byte-exact where nothing was
 * edited. A note on an empty row grows its music block, which moves to the file end (insertSilmarilsNote).
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseSilmarilsFile } from '@/lib/import/formats/SilmarilsParser';
import { patchModuleByLayout } from './layoutPatch';

export interface SilmarilsExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportSilmarils(song: TrackerSong): Promise<SilmarilsExportResult> {
  const src = song.uadeEditableFileData;
  if (!src) throw new Error('Silmarils export needs the module the song was loaded from');
  const layout = song.uadePatternLayout;
  if (!layout) throw new Error('Silmarils export needs the pattern layout the song was loaded with');
  const name = (song.uadeEditableFileName ?? 'module.mok').split('/').pop() ?? 'module.mok';
  const r = patchModuleByLayout(src, layout, song.patterns);
  const warnings: string[] = [];
  if (r.unplaced.length > 0) warnings.push(`${r.unplaced.length} note(s) typed on rows the module has no place for were not saved`);
  // The module names an instrument for a voice until the next Select command, not per note; the export writes note bytes only.
  const saved = parseSilmarilsFile(r.bytes.slice().buffer as ArrayBuffer, name, song.fileSubsongs).patterns;
  const lost = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.filter((cell, ri) =>
    cell.note > 0 && cell.instrument > 0 && cell.instrument !== saved[pi]?.channels[ci]?.rows[ri]?.instrument))).length;
  if (lost > 0) warnings.push(`${lost} instrument change(s) were not saved: the format sets the instrument for a voice, not for a note`);
  return { data: r.bytes, filename: name, warnings };
}
