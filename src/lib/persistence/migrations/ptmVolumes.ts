/**
 * PolyTracker / ProTracker 3.6 grids saved before 2026-12-23 hold the file's volume (0-64) as it is, where the volume
 * column counts from 0x10: a volume of 0 was lost and every other one played too low. A saved song keeps its module
 * bytes, so an old grid is told from a new one by comparing it with today's decode: that makes the step idempotent.
 */
import { decodePTM, isPTMFormat } from '@/lib/import/formats/PTMParser';
import { hashCell } from '@/lib/song/gridBaseline';
import type { ModuleNoteBytes } from './moduleNoteNames';
import type { Pattern, TrackerCell } from '@/types/tracker';

/** Mutates its arguments. `baseline` (hashes of the unedited cells) moves along, or every cell would count as an edit. */
export function migratePtmVolumes(patterns: Pattern[], engine: ModuleNoteBytes, baseline?: number[][] | null): void {
  const file = engine.libopenmptFileData ?? engine.uadeEditableFileData;
  if (!file) return;
  const bytes = new Uint8Array(file).slice().buffer;
  if (!isPTMFormat(bytes)) return;
  let saved: Pattern[];
  try {
    saved = decodePTM(bytes, 'saved.ptm').patterns;
  } catch (e) {
    console.warn('[migration] saved PTM module not readable, volumes kept as saved', e);
    return;
  }
  const cells: Array<{ cell: TrackerCell; fresh: TrackerCell; p: number; i: number }> = [];
  patterns.forEach((pat, p) => {
    let i = 0;
    pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const fresh = saved[p]?.channels[c]?.rows[r];
      if (fresh) cells.push({ cell, fresh, p, i });
      i++;
    }));
  });

  let old = 0, now = 0;
  for (const { cell, fresh } of cells) {
    if (fresh.volume === 0) continue;
    if (cell.volume === fresh.volume - 0x10) old++;
    else if (cell.volume === fresh.volume) now++;
  }
  if (old <= now) return;

  for (const { cell, fresh, p, i } of cells) {
    if (baseline?.[p]?.[i] === hashCell(cell)) {
      Object.assign(cell, { volume: fresh.volume, effTyp: fresh.effTyp, eff: fresh.eff });
      baseline[p][i] = hashCell(cell);
    } else if (cell.volume > 0 && cell.volume === fresh.volume - 0x10) {
      cell.volume = fresh.volume;
    }
  }
}
