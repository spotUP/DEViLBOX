/**
 * StrcExporter.ts - write a ZXAY STRC (compiled Sound Tracker) song back to its own file.
 *
 * The file the song was loaded from (ayFileData) gets the edited cells encoded into it (applyStrcGridEdits), so an
 * unedited song exports byte-identical. What the file cannot take is named in the warnings.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { applyStrcGridEdits, strcSongInfo } from '@/lib/import/formats/strcGrid';

export interface StrcExportResult { data: Uint8Array; filename: string; warnings: string[] }

export async function exportStrc(song: TrackerSong): Promise<StrcExportResult> {
  if (!(song.ayFileData instanceof ArrayBuffer)) throw new Error('STRC export needs the file the song was loaded from');
  const original = new Uint8Array(song.ayFileData);
  const { bytes: data, warnings } = applyStrcGridEdits(original, song.patterns);
  const info = strcSongInfo(original);
  if (info && song.initialSpeed >= 1 && song.initialSpeed <= 255) data[info.speedAt] = song.initialSpeed;
  // shortcut: the order list is written back as stored, its end lies against the sample tables; needs moving tables to grow.
  if (info && info.order.join() !== song.songPositions.join()) warnings.push('The changed pattern order was not written: a STRC file keeps its own order');
  const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data, filename: `${base}.strc`, warnings };
}
