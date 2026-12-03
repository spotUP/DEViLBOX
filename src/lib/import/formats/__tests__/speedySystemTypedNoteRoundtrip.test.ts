/**
 * Speedy System typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * exporter (the shared Dave Lowe section writer) and reads back in its cell; an unedited save is byte-exact. A section
 * is shared by every position that plays it, so the cells reading the edited section move with it; every other cell
 * reads back equal.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSpeedySystemFile } from '@/lib/import/formats/SpeedySystemParser';
import { exportSpeedySystem } from '@/lib/export/SpeedySystemExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

afterAll(() => setGridBaseline(null));

const raw = new Uint8Array(readFileSync('public/data/songs/speedy-system/pauker_rap_2.ss'));
const load = (b: Uint8Array) => parseSpeedySystemFile(b.slice().buffer as ArrayBuffer, 'pauker_rap_2.ss');
type Song = Awaited<ReturnType<typeof load>>;
const rows = (s: Song) => s.patterns.map((p) => p.channels.map((c) => c.rows));

describe('Speedy System typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    const song = await load(raw);
    expect(song.uadeVariableLayout).toBeTruthy();
    setGridBaseline(baselineOf(song.patterns));
    const res = await exportSpeedySystem(song);
    expect(res.warnings).toEqual([]);
    expect(Array.from(res.data)).toEqual(Array.from(raw));
  });

  it('reloads a typed note in its cell and leaves every cell outside its section', async () => {
    const song = await load(raw);
    const layout = song.uadeVariableLayout!;
    const before = structuredClone(rows(song));
    let at: { p: number; ch: number; r: number } | null = null;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 12 && cell.note < 80 && layout.trackMap[p]?.[ch] >= 0) at = { p, ch, r };
    })));
    expect(at).not.toBeNull();
    const e = at!;
    setGridBaseline(baselineOf(song.patterns));
    const typed = before[e.p][e.ch][e.r].note + 1;
    song.patterns[e.p].channels[e.ch].rows[e.r] = { ...song.patterns[e.p].channels[e.ch].rows[e.r], note: typed };
    const res = await exportSpeedySystem(song);
    expect(res.warnings).toEqual([]);
    const got = rows(await load(res.data));
    expect(got[e.p][e.ch][e.r].note).toBe(typed);
    const fp = layout.trackMap[e.p][e.ch];
    got.forEach((pat, p) => pat.forEach((cells, ch) => {
      if (layout.trackMap[p]?.[ch] === fp) cells[e.r].note = before[p][ch][e.r].note;
    }));
    expect(got).toEqual(before);
  });
});
