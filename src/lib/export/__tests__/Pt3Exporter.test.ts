/**
 * .pt3 export writes the song back to its own module: unedited it is byte-identical, and a note edited in the grid
 * survives export + re-import (every other cell unchanged).
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { songBuffer, ROOT } from '@/engine/__tests__/workletHarness';
import { parseZxtuneFile } from '@/lib/import/formats/ZxtuneParser';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';

const createPt3 = async () => (await import('../../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
const NAME = 'D-Juice_-_Plaintive__1999_.pt3';
const bytes = (d: Blob | Uint8Array | ArrayBuffer) => d instanceof Uint8Array ? d : new Uint8Array(d as ArrayBuffer);

describe('PT3 export', () => {
  it('unedited song exports byte-exact', async () => {
    const raw = songBuffer(`public/data/songs/PT3/${NAME}`);
    const song = await parseZxtuneFile(NAME, raw.slice(0), createPt3);
    const r = await exportNativeSong(song);
    expect(r?.filename.endsWith('.pt3')).toBe(true);
    expect([...bytes(r!.data)]).toEqual([...new Uint8Array(raw)]);
  });

  it('an edited note survives export + re-import', async () => {
    const song = await parseZxtuneFile(NAME, songBuffer(`public/data/songs/PT3/${NAME}`), createPt3);
    const hits = song.pt3NoteOffsets!.flatMap((rows, pattern) => rows.flatMap((cols, row) => cols.flatMap((off, channel) => {
      const n = song.patterns[pattern].channels[channel].rows[row].note;
      return off >= 0 && n > 0 && n < 90 ? [{ pattern, row, channel, n }] : [];
    })));
    const { pattern, row, channel, n } = hits[0];
    song.patterns[pattern].channels[channel].rows[row] = { ...song.patterns[pattern].channels[channel].rows[row], note: n + 2 };
    const r = await exportNativeSong(song);
    const out = bytes(r!.data);
    const again = await parseZxtuneFile(NAME, out.slice().buffer, createPt3);
    expect(again.patterns[pattern].channels[channel].rows[row].note).toBe(n + 2);
    const cellsOf = (s: typeof song) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => x.note)));
    expect(cellsOf(again)).toEqual(cellsOf(song));
  });
});
