/**
 * Dynamic Synthesizer typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of a real
 * dns. song, with the instrument in force, is saved by the product's native export (exportNativeSong ->
 * exportDynamicSynthesizer) and read back in its cell after a reload through parseDynamicSynthesizerFile; every other cell reads back
 * equal. A pattern played at more than one position shows the note in each copy, so a cell that was empty may also
 * show the typed note (dynamicSynthesizerEdits.ts: a note on an empty row overwrites that step's zero word in place);
 * no other change is allowed. The cell is the first one the exporter writes. An unedited save is byte-exact.
 * The repo holds one Dynamic Synthesizer song, so one file is used.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDynamicSynthesizerFile } from '@lib/import/formats/DynamicSynthesizerParser';
import { buildDnsGrid } from '@lib/import/formats/dynamicSynthesizerGrid';
import { applyDnsGridEdits } from '@lib/import/formats/dynamicSynthesizerEdits';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = 'public/data/songs/dynamic-synthesizer';
const FILES = ['dns.ptc'];
const NOTE = 40;
const load = (b: Uint8Array, name: string) => parseDynamicSynthesizerFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, name);
const grid = buildDnsGrid;
const apply = applyDnsGridEdits;
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data as Uint8Array;
};

describe.each(FILES)('Dynamic Synthesizer typed note round trip: %s', (name) => {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), DIR, name)));

  it('saves an unedited song byte-exact', async () => {
    const song = load(raw, name);
    expect(song.uadeVariableLayout).toBeTruthy();
    const out = await save(song);
    expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
    expect(rows(load(out, name))).toEqual(rows(song));
  });

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const song = load(raw, name);
    const before = rows(song);
    const g = grid(raw);
    if (typeof g === 'string') throw new Error(g);
    // the first empty row after a note of the same voice that the exporter can write
    let hit: { p: number; ch: number; r: number; instrument: number } | null = null;
    outer: for (let p = 0; p < before.length; p++) for (let ch = 0; ch < before[p].length; ch++) {
      const c = before[p][ch];
      for (let r = 1; r < c.length; r++) {
        if (c[r].note !== 0 || c[r].instrument !== 0 || c[r - 1].note === 0 || c[r - 1].note >= 97) continue;
        const patterns = structuredClone(g.patterns);
        Object.assign(patterns[p].channels[ch].rows[r], { note: NOTE, instrument: c[r - 1].instrument });
        const res = apply(raw, patterns);
        if (res.warnings.length > 0 || Buffer.from(res.data).equals(Buffer.from(raw))) continue;
        hit = { p, ch, r, instrument: c[r - 1].instrument };
        break outer;
      }
    }
    expect(hit).not.toBeNull();
    const t = hit!;
    const typed = { note: NOTE, instrument: t.instrument };
    Object.assign(song.patterns[t.p].channels[t.ch].rows[t.r], typed);

    const after = rows(load(await save(song), name));
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((was, r) => {
      const now = after[p][ch][r];
      // a repeat of the same pattern shows the typed note too; nothing else may move
      if (now.note !== was.note || now.instrument !== was.instrument) {
        expect([was.note, was.instrument]).toEqual([0, 0]);
        expect([now.note, now.instrument]).toEqual([typed.note, typed.instrument]);
      } else expect(now).toEqual(was);
    })));
  });
});
