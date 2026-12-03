/**
 * MCMD typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .mcmd song are saved
 * by the product's native export (exportNativeSong, layout route -> exportMcmd -> patchModuleByLayout /
 * encodeMcmdCell) and read back in their cells after a reload through parseMcmdFile; every untouched cell reads back
 * equal. One edit changes an existing note, the other types a note into an empty cell of another voice. A pool
 * pattern several track rows play shows the edit in each of them, by design.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMcmdFile } from '@lib/import/formats/MCMDParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'ep-trmonsterbusiness.mcmd';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/mcmd', NAME)));
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array) => { const s = parseMcmdFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, NAME); setGridBaseline(baselineOf(s.patterns)); return s; };
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  expect(res!.filename.endsWith('.mcmd')).toBe(true);
  return res!.data as Uint8Array;
};

describe('MCMD typed note round trip', () => {
  it('saves an unedited song byte-exact and to the same grid', async () => {
    const song = load(raw);
    const out = await save(song);
    expect(Array.from(out)).toEqual(Array.from(raw));
    expect(rows(load(out))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell of another voice, leaving every other cell', async () => {
    const song = load(raw);
    const before = rows(song);
    const off = song.uadePatternLayout!.getCellFileOffset!;
    let a: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!a && off(p, r, ch) >= 0 && cell.note > 1 && cell.note < 95 && cell.instrument > 0) a = { p, ch, r }; })));
    expect(a).not.toBeNull();
    const e = a!;
    let b: { p: number; ch: number; r: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => { if (!b && ch !== e.ch && off(p, r, ch) >= 0 && cell.note === 0 && cell.instrument === 0) b = { p, ch, r }; })));
    expect(b).not.toBeNull();
    const f = b!;

    const typedA = before[e.p][e.ch][e.r].note + 1;
    const typedB = { note: 49, instrument: before[e.p][e.ch][e.r].instrument }; // C-4 with the instrument the song already uses
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[f.p].channels[f.ch].rows[f.r], typedB);

    // Every grid cell that shows the same module bytes as an edited cell reads the edit back; all others stay equal.
    const expected = rows(song);
    const oa = off(e.p, e.r, e.ch), ob = off(f.p, f.r, f.ch);
    expected.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      const o = off(p, r, ch);
      if (o === oa) cell.note = typedA;
      if (o === ob) Object.assign(cell, typedB);
    })));
    expect(rows(load(await save(song)))).toEqual(expected);
  });
});
