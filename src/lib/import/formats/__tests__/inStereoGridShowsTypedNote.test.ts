/**
 * InStereo! 1.0 / 2.0 grid shows the typed note (owner rule 2026-12-01): the note cell is the track line's note byte,
 * as the InStereo! editor shows it. The position's note transpose is a play-time pitch change: the layout reports it
 * through playTranspose and never bakes it into the cell.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseInStereo1File } from '@/lib/import/formats/InStereo1Parser';
import { parseInStereo2File } from '@/lib/import/formats/InStereo2Parser';

const cases: Array<[string, (b: Uint8Array, n: string) => TrackerSong | null]> = [
  ['instereo!/fantasi8.is', (b, n) => parseInStereo1File(b, n)],
  ['instereo!-2.0/spaceflight.is20', (b, n) => parseInStereo2File(b, n)],
  ['instereo!-2.0/stereo_feeling.is20', (b, n) => parseInStereo2File(b, n)],
];

describe.each(cases)('InStereo %s: the grid shows the typed note', (path, parse) => {
  it('every note cell equals its stored track line note; the transpose is play-time only', () => {
    const bytes = new Uint8Array(readFileSync(`public/data/songs/${path}`));
    const song = parse(bytes.slice(), path.split('/')[1])!;
    const layout = song.uadePatternLayout!;
    let compared = 0, transposed = 0;
    const mismatches: string[] = [];
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      const off = layout.getCellFileOffset!(pi, row, ch);
      if (off < 0 || off + 4 > bytes.length) return;
      const typed = layout.decodeCell!(bytes.subarray(off, off + 4)).note;
      if (typed <= 0 || typed >= 97) return;
      compared++;
      if ((layout.playTranspose?.(pi, row, ch) ?? 0) !== 0) transposed++;
      if (cell.note !== typed && mismatches.length < 5) mismatches.push(`pos ${pi} ch ${ch} row ${row}: grid ${cell.note}, typed ${typed}`);
    })));
    expect(compared, 'the song has notes').toBeGreaterThan(0);
    expect(mismatches, 'grid note = typed note').toEqual([]);
    expect(transposed, 'the song plays notes under a non-zero note transpose').toBeGreaterThan(0);
  });
});
