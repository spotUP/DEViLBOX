/**
 * Composer 667 typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): notes typed in the grid of a real .667 song are
 * saved by the product's native export (exportNativeSong, layout route -> exportComposer667 -> patchModuleByLayout /
 * encode669Cell) and read back in their cells after a reload through parseComposer667File; every untouched cell reads
 * back equal. One edit changes an existing note, the other types a note into a cell with no note and no instrument.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseComposer667File } from '@lib/import/formats/Composer667Parser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const NAME = 'speed fighter.667';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/composer-667', NAME)));
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array) => { const s = parseComposer667File(b, NAME); expect(s).not.toBeNull(); setGridBaseline(baselineOf(s!.patterns)); return s!; };
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data as Uint8Array;
};

describe('Composer 667 typed note round trip', () => {
  it('saves an unedited song to the same grid', async () => {
    const song = load(raw);
    expect(rows(load(await save(song)))).toEqual(rows(song));
  });

  it('reloads a changed note and a note typed in an empty cell, leaving every other cell', async () => {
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
    // A 669 note always carries a volume nibble; a note typed with no volume is saved at full volume (nibble 15 reads 65).
    const readB = { ...typedB, volume: 65 };
    song.patterns[e.p].channels[e.ch].rows[e.r].note = typedA;
    Object.assign(song.patterns[f.p].channels[f.ch].rows[f.r], typedB);

    // Every grid cell that shows the same module bytes as an edited cell reads the edit back; all others stay equal.
    const expected = rows(song);
    const oa = off(e.p, e.r, e.ch), ob = off(f.p, f.r, f.ch);
    expected.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      const o = off(p, r, ch);
      if (o === oa) cell.note = typedA;
      if (o === ob) Object.assign(cell, readB);
    })));
    expect(rows(load(await save(song)))).toEqual(expected);
  });
});
