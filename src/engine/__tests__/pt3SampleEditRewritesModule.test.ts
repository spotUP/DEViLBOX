/**
 * A PT3 song lists the module's own samples as instruments (id N = sample N), and an instrument-column edit
 * rewrites the line's sample byte in place: the C++ decoder reads the edited module back with the new sample on
 * that cell and every other cell unchanged.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { songBuffer, ROOT } from './workletHarness';
import { parseZxtuneFile } from '@/lib/import/formats/ZxtuneParser';
import { applyPt3ModuleEdits } from '@engine/pt3/pt3ModuleEdits';

const createPt3 = async () => (await import('../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
const NAME = 'D-Juice_-_Plaintive__1999_.pt3';

describe('PT3 sample column', () => {
  it('lists the module samples and writes an instrument edit into the module', async () => {
    const song = await parseZxtuneFile(NAME, songBuffer(`public/data/songs/PT3/${NAME}`), createPt3);
    const ids = song.instruments.map((i) => i.id);
    expect(ids.length).toBeGreaterThan(3);
    for (const pat of song.patterns) for (const ch of pat.channels) for (const c of ch.rows) {
      if (c.instrument) expect(ids).toContain(c.instrument);
    }

    // First cell whose line stores a sample byte; pick another sample the module defines.
    const hits = song.pt3SampleOffsets!.flatMap((rows, pattern) => rows.flatMap((cols, row) => cols.flatMap((off, channel) =>
      off >= 0 && song.patterns[pattern].channels[channel].rows[row].instrument ? [{ pattern, row, channel }] : [])));
    expect(hits.length).toBeGreaterThan(0);
    const { pattern, row, channel } = hits[0];
    const old = song.patterns[pattern].channels[channel].rows[row];
    const next = ids.find((id) => id !== old.instrument)!;
    const before = new Uint8Array(song.zxtuneFileData!).slice();

    await applyPt3ModuleEdits(song, [{ pattern, row, channel, cell: { ...old, instrument: next } }]);

    const after = new Uint8Array(song.zxtuneFileData!);
    expect(after.length).toBe(before.length);
    expect([...after].filter((b, k) => b !== before[k]).length).toBe(1);
    const again = await parseZxtuneFile(NAME, song.zxtuneFileData!.slice(0), createPt3);
    expect(again.patterns[pattern].channels[channel].rows[row].instrument).toBe(next);
    expect(again.patterns[pattern].channels[channel].rows[row].note).toBe(old.note);
  });
});
