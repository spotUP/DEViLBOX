/**
 * Beathoven Synthesizer typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of
 * a real .bss song, with the instrument in force, is saved by the product's native export (exportNativeSong ->
 * exportBeathoven) and read back in its cell after a reload through parseBeathovenFile; every other cell reads back
 * equal. A stream played more than once shows the split note in each copy, so a cell that was empty may also show the
 * typed note (beathovenEdits.ts addNote); no other change is allowed. Not every held note can be split (the edit is
 * refused with a warning), so the cell is the first one the exporter writes, as in beathovenAddNote.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBeathovenFile } from '@lib/import/formats/BeathovenParser';
import { buildBthGrid } from '@lib/import/formats/beathovenGrid';
import { applyBeathovenGridEdits } from '@lib/import/formats/beathovenEdits';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const FILES = ['beathoven_smallest.bss', 'tristar cracktro.bss'];
const NOTE = 40;
const load = (b: Uint8Array, name: string) => parseBeathovenFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data as Uint8Array;
};

describe.each(FILES)('Beathoven typed note round trip: %s', (name) => {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/beathoven-synthesizer', name)));

  it('saves an unedited song to the same grid', async () => {
    const song = load(raw, name);
    expect(rows(load(await save(song), name))).toEqual(rows(song));
  });

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const song = load(raw, name);
    const before = rows(song);
    const g = buildBthGrid(raw);
    if (typeof g === 'string') throw new Error(g);
    // the first empty row after a note of the same voice that the exporter can split
    let hit: { p: number; ch: number; r: number; instrument: number } | null = null;
    outer: for (let p = 0; p < before.length; p++) for (let ch = 0; ch < before[p].length; ch++) {
      const c = before[p][ch];
      for (let r = 1; r < c.length; r++) {
        if (c[r].note !== 0 || c[r].instrument !== 0 || c[r - 1].note === 0 || c[r - 1].note >= 97) continue;
        const patterns = structuredClone(g.patterns);
        Object.assign(patterns[p].channels[ch].rows[r], { note: NOTE, instrument: c[r - 1].instrument });
        if (applyBeathovenGridEdits(raw, patterns).warnings.length > 0) continue;
        hit = { p, ch, r, instrument: c[r - 1].instrument };
        break outer;
      }
    }
    expect(hit).not.toBeNull();
    const t = hit!;
    const typed = { note: NOTE, instrument: t.instrument };
    Object.assign(song.patterns[t.p].channels[t.ch].rows[t.r], typed);

    const out = await save(song);
    expect(out.length).toBeGreaterThan(raw.length);
    const after = rows(load(out, name));
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((was, r) => {
      const now = after[p][ch][r];
      // a repeat of the same stream shows the typed note too; nothing else may move
      if (now.note !== was.note || now.instrument !== was.instrument) {
        expect([was.note, was.instrument]).toEqual([0, 0]);
        expect([now.note, now.instrument]).toEqual([typed.note, typed.instrument]);
      } else expect(now).toEqual(was);
    })));
  });
});
