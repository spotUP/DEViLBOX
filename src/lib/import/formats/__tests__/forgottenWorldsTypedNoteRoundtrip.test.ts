/**
 * Forgotten Worlds typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of a real
 * .fw song, with the instrument in force, is saved by the product's native export (exportNativeSong, layout route ->
 * exportForgottenWorlds) and read back in its cell after a reload through parseForgottenWorldsFile. The grid is the
 * replayer's tick line, so an empty row lies inside a note or rest: the exporter splits that event (ForgottenWorldsParser.ts
 * insertForgottenWorldsNote) and every later event keeps its tick. Every other cell reads back equal, except copies of the
 * typed note where its sub-pattern is called again.
 * An unedited save is byte-exact.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseForgottenWorldsFile } from '@lib/import/formats/ForgottenWorldsParser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { FORGOTTEN_WORLDS_PERIODS } from '@/engine/uade/encoders/ForgottenWorldsEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';

const DIR = 'public/data/songs/forgotten-worlds';
const FILES = ['forgotten worlds intro.fw', 'forgotten worlds theend.fw'];
// A note the format can hold: the grid note of one of the player's periods.
const NOTE = periodToGridNote(FORGOTTEN_WORLDS_PERIODS[20]);
// The product sets the grid baseline when a song loads; the exporter writes the cells that differ from it.
const load = (b: Uint8Array, name: string) => {
  const s = parseForgottenWorldsFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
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

describe.each(FILES)('Forgotten Worlds typed note round trip: %s', (name) => {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), DIR, name)));

  it('saves an unedited song byte-exact', async () => {
    const song = load(raw, name);
    expect(song.uadePatternLayout).toBeTruthy();
    const out = await save(song);
    expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
    expect(rows(load(out, name))).toEqual(rows(song));
  });

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const before = rows(load(raw, name));
    // the first empty command row after a note of the same voice that the exporter can write
    let hit: { p: number; ch: number; r: number; instrument: number } | null = null;
    outer: for (let p = 0; p < before.length; p++) for (let ch = 0; ch < before[p].length; ch++) {
      const c = before[p][ch];
      for (let r = 1; r < c.length; r++) {
        if (c[r].note !== 0 || c[r - 1].note === 0 || c[r - 1].note >= 97) continue;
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

    const after = rows(load(await save(song), name));
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    after.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((now, r) => {
      if (p === t.p && ch === t.ch && r === t.r) return;
      const was = before[p][ch][r];
      if (was.note === 0 && now.note === NOTE) return; // the typed note where its sub-pattern is called again
      expect(now).toEqual(was);
    })));
  });
});
