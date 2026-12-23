/**
 * Desire typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of a real
 * .dsr song, with the instrument in force, is saved by the product's native export (exportNativeSong, layout route ->
 * exportDesire) and read back in its cell after a reload through parseDesireFile; every other cell reads
 * back equal, except cells that show the same module bytes (a track played at more than one position), which read the
 * typed note too. The cell is the first one after a note that the exporter writes with no warning. An unedited save is
 * byte-exact. The repo holds one Desire song, so one file is used.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDesireFile } from '@lib/import/formats/DesireParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = 'public/data/songs/desire';
const FILES = ['batmanreturns.dsr'];
const NOTE = 40;
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array, name: string) => {
  const s = parseDesireFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
  setGridBaseline(baselineOf(s.patterns));
  return s;
};
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const exportRaw = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('layoutExporter');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  return res!;
};
const save = async (s: TrackerSong) => {
  const res = await exportRaw(s);
  expect(res.warnings).toEqual([]);
  return res.data as Uint8Array;
};

describe.each(FILES)('Desire typed note round trip: %s', (name) => {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), DIR, name)));

  it('saves an unedited song byte-exact', async () => {
    const song = load(raw, name);
    expect(song.uadeVariableLayout).toBeTruthy();
    const out = await save(song);
    expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
    expect(rows(load(out, name))).toEqual(rows(song));
  });

  it('lists a sample for every instrument number in the grid', () => {
    const song = load(raw, name);
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.instrument))).filter(Boolean));
    expect(used.size).toBeGreaterThan(0);
    for (const id of used) expect(song.instruments.find((i) => i.id === id)?.sample, `instrument ${id}`).toBeTruthy();
  });

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const before = rows(load(raw, name));
    const off = (s: TrackerSong) => (p: number, r: number, ch: number) =>
      s.uadeVariableLayout!.noteBytes!.find((b) => b.pattern === p && b.row === r && b.channel === ch)?.offset ?? -1;
    // the first empty row after a note of the same voice that the exporter can write
    let hit: { p: number; ch: number; r: number; instrument: number } | null = null;
    outer: for (let p = 0; p < before.length; p++) for (let ch = 0; ch < before[p].length; ch++) {
      const c = before[p][ch];
      for (let r = 1; r < c.length; r++) {
        if (c[r].note !== 0 || c[r].instrument !== 0 || c[r - 1].note === 0 || c[r - 1].note >= 97) continue;
        const probe = load(raw, name);
        Object.assign(probe.patterns[p].channels[ch].rows[r], { note: NOTE, instrument: c[r - 1].instrument });
        const res = await exportRaw(probe);
        if (res.warnings.length > 0 || Buffer.from(res.data as Uint8Array).equals(Buffer.from(raw))) continue;
        hit = { p, ch, r, instrument: c[r - 1].instrument };
        break outer;
      }
    }
    expect(hit).not.toBeNull();
    const t = hit!;
    const song = load(raw, name);
    const typed = { note: NOTE, instrument: t.instrument };
    Object.assign(song.patterns[t.p].channels[t.ch].rows[t.r], typed);
    const at = off(song)(t.p, t.r, t.ch);

    const reloaded = load(await save(song), name);
    const after = rows(reloaded);
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((was, r) => {
      const now = after[p][ch][r];
      // a cell that shows the same module bytes reads the typed note too (an inserted note: a repeat of its track); nothing else may move
      if (now.note !== was.note || now.instrument !== was.instrument) {
        if (at >= 0) expect(off(reloaded)(p, r, ch)).toBe(at);
        expect([was.note, was.instrument]).toEqual([0, 0]);
        expect([now.note, now.instrument]).toEqual([typed.note, typed.instrument]);
      } else expect(now).toEqual(was);
    })));
  });
});
