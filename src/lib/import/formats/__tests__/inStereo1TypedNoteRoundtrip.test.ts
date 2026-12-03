/**
 * InStereo! 1.0 typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter and reads back in its cell; every untouched cell reads back equal, and an unedited save is byte-exact.
 * A track line other positions also read is copied out first (InStereo1Exporter), so no other cell moves.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseInStereo1File } from '@/lib/import/formats/InStereo1Parser';
import { exportInStereo1 } from '@/lib/export/InStereo1Exporter';

const raw = new Uint8Array(readFileSync('public/data/songs/instereo!/fantasi8.is'));
const load = (b: Uint8Array) => parseInStereo1File(b.slice(), 'fantasi8.is')!;
const save = async (s: ReturnType<typeof load>) => {
  const res = await exportInStereo1(s);
  expect(res.warnings).toEqual([]);
  return new Uint8Array(await (res.data as Blob).arrayBuffer());
};
const rows = (s: ReturnType<typeof load>) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('InStereo! 1.0 typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    expect(await save(load(raw))).toEqual(raw);
  });

  it('reloads a typed note in its cell and leaves every other cell', async () => {
    const song = load(raw);
    const before = structuredClone(rows(song));
    let at: { p: number; ch: number; r: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 1 && cell.note < 90) at = { p, ch, r };
    })));
    expect(at).not.toBeNull();
    const e = at!;
    const typed = before[e.p][e.ch][e.r].note + 1;
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typed;
    const got = rows(load(await save(song)));
    expect(got[e.p][e.ch][e.r].note).toBe(typed);
    got[e.p][e.ch][e.r].note = before[e.p][e.ch][e.r].note;
    expect(got).toEqual(before);
  });
});
