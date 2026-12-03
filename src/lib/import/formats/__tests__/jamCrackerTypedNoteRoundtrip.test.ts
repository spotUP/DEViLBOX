/**
 * JamCracker typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter and reads back in its cell; every untouched cell reads back equal, and an unedited save is byte-exact.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseJamCrackerFile } from '@/lib/import/formats/JamCrackerParser';
import { exportAsJamCracker } from '@/lib/export/JamCrackerExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';

const raw = new Uint8Array(readFileSync('public/data/songs/jamcracker/freehand-spreadtro.jam'));
const load = async (b: Uint8Array) => {
  const song = await parseJamCrackerFile(b.slice().buffer as ArrayBuffer, 'freehand-spreadtro.jam');
  setGridBaseline(baselineOf(song.patterns));
  return song;
};
const save = async (s: Awaited<ReturnType<typeof load>>) => new Uint8Array(await (await exportAsJamCracker(s)).data.arrayBuffer());
const rows = (s: Awaited<ReturnType<typeof load>>) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('JamCracker typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    expect(await save(await load(raw))).toEqual(raw);
  });

  it('reloads a typed note in its cell and leaves every other cell', async () => {
    const song = await load(raw);
    const before = structuredClone(rows(song));
    let at: { p: number; ch: number; r: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 0 && cell.note !== 25) at = { p, ch, r };
    })));
    const e = at!;
    expect(e).not.toBeNull();
    song.patterns[e.p].channels[e.ch].rows[e.r].note = 25; // typed C-2 (JamCracker note index 13)
    const out = await save(song);
    expect(out.length).toBe(raw.length);
    const got = rows(await load(out));
    expect(got[e.p][e.ch][e.r].note).toBe(25);
    got[e.p][e.ch][e.r].note = before[e.p][e.ch][e.r].note;
    expect(got).toEqual(before);
  });
});
