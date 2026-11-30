/**
 * A PT3 cell shows the line's ornament, and an ornament-column edit rewrites the stored ornament byte in place:
 * the C++ decoder reads the edited module back with the new ornament on that cell and the note unchanged.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { songBuffer, ROOT } from './workletHarness';
import { parseZxtuneFile } from '@/lib/import/formats/ZxtuneParser';
import { applyPt3ModuleEdits } from '@engine/pt3/pt3ModuleEdits';

const createPt3 = async () => (await import('../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
const NAME = 'D-Juice_-_Plaintive__1999_.pt3';

describe('PT3 ornament column', () => {
  it('writes an ornament edit into the module byte that stores it', async () => {
    const song = await parseZxtuneFile(NAME, songBuffer(`public/data/songs/PT3/${NAME}`), createPt3);
    expect(song.patterns[0].channels[0].rows[0].ornament).toBeDefined();

    const hits = song.pt3OrnamentOffsets!.flatMap((rows, pattern) => rows.flatMap((cols, row) => cols.flatMap((off, channel) =>
      off >= 0 && (song.patterns[pattern].channels[channel].rows[row].ornament ?? -1) >= 0 ? [{ pattern, row, channel }] : [])));
    expect(hits.length).toBeGreaterThan(0);
    const { pattern, row, channel } = hits[0];
    const old = song.patterns[pattern].channels[channel].rows[row];
    const next = ((old.ornament ?? 0) + 1) & 15;
    const before = new Uint8Array(song.zxtuneFileData!).slice();

    await applyPt3ModuleEdits(song, [{ pattern, row, channel, cell: { ...old, ornament: next } }]);

    const after = new Uint8Array(song.zxtuneFileData!);
    expect(after.length).toBe(before.length);
    expect([...after].filter((b, k) => b !== before[k]).length).toBe(1);
    const again = await parseZxtuneFile(NAME, song.zxtuneFileData!.slice(0), createPt3);
    expect(again.patterns[pattern].channels[channel].rows[row].ornament).toBe(next);
    expect(again.patterns[pattern].channels[channel].rows[row].note).toBe(old.note);
  });
});
