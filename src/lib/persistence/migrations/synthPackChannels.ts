/**
 * SynthPack grids saved before 2026-12-24 show the file's columns in file order; the player's voices 3 and 4 read them
 * the other way round, so the importer now shows column 4 on channel 3. An edit is restored at its grid position, so an
 * old project's edits on channels 3 and 4 would land on the other column's notes. The old order is told from the new one
 * by decoding the module the project keeps: that makes the step idempotent.
 */
import { isSynthPackFormat, parseSynthPackFile } from '@/lib/import/formats/SynthPackParser';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types/tracker';

type SynthPackEngine = Partial<Pick<TrackerSong, 'uadeEditableFileData' | 'uadeEditableFileName' | 'nuadeFileData' | 'nuadeFileName'>>;

const same = (a: TrackerCell, b: TrackerCell): boolean => a.note === b.note && a.instrument === b.instrument;

/**
 * Mutates its arguments: exchanges the rows of channels 3 and 4 with their hashes. Mute, pan and volume stay: they always
 * acted on the voice, not on the column shown.
 */
export function migrateSynthPackChannels(patterns: Pattern[], engine: SynthPackEngine, ...baselines: Array<number[][] | null | undefined>): void {
  const file = engine.uadeEditableFileData ?? engine.nuadeFileData;
  const name = engine.uadeEditableFileName ?? engine.nuadeFileName ?? '';
  if (!file || !isSynthPackFormat(file, name)) return;
  const fresh = parseSynthPackFile(file, name).patterns;

  let old = 0, now = 0;
  patterns.forEach((pat, p) => {
    const [, , third, fourth] = fresh[p]?.channels ?? [];
    third?.rows.forEach((a, r) => {
      const b = fourth.rows[r];
      const x = pat.channels[2]?.rows[r], y = pat.channels[3]?.rows[r];
      if (!x || !y || same(a, b)) return;
      if (same(x, b) && same(y, a)) old++;
      else if (same(x, a) && same(y, b)) now++;
    });
  });
  if (old <= now) return;

  patterns.forEach((pat, p) => {
    const [, , third, fourth] = pat.channels;
    if (!third || !fourth) return;
    [third.rows, fourth.rows] = [fourth.rows, third.rows];
    const n = third.rows.length;
    for (const hashes of baselines) {
      const h = hashes?.[p];
      if (h && h.length >= 4 * n) h.splice(2 * n, 2 * n, ...h.slice(3 * n, 4 * n), ...h.slice(2 * n, 3 * n));
    }
  });
}
