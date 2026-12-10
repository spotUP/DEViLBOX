import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseForgottenWorldsFile } from '@/lib/import/formats/ForgottenWorldsParser';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { setGridBaseline, baselineOf, extraBaselineOf } from '@/lib/song/gridBaseline';

// The grid is the replayer's tick line (one row = speed ticks, calls inlined), so a note typed on an empty row splits the
// note or rest that sounds there and every later event keeps its tick.
const name = 'forgotten worlds intro.fw';
const load = () => { const b = readFileSync(`public/data/songs/forgotten-worlds/${name}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
type Song = ReturnType<typeof parseForgottenWorldsFile>;
const notes = (song: Song) => song.patterns.map((pat) => pat.channels.map((c) => c.rows.map((x) => x.note)));
const fresh = () => { const s = parseForgottenWorldsFile(load(), name); setGridBaseline(baselineOf(s.patterns), extraBaselineOf(s.patterns)); return s; };
const typeAndReload = (s: Song, p: number, c: number, r: number, note: number) => {
  s.patterns[p].channels[c].rows[r] = { ...s.patterns[p].channels[c].rows[r], note };
  const out = patchModuleByLayout(load(), s.uadePatternLayout!, s.patterns);
  return { out, back: parseForgottenWorldsFile(out.bytes.slice().buffer as ArrayBuffer, name) };
};
// Every cell reads as before, except empty cells that now hold `note` (the typed one, and its copies in a shared sub-pattern).
const onlyAdded = (before: number[][][], after: number[][][], note: number) => {
  expect(after.length).toBe(before.length);
  let added = 0;
  after.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((n, r) => {
    if (n === before[p][ch][r]) return;
    expect(before[p][ch][r]).toBe(0);
    expect(n).toBe(note);
    added++;
  })));
  return added;
};

describe('Forgotten Worlds note on an empty row', () => {
  it('a note inside a sounding note or rest splits it; no other note moves', () => {
    const s = fresh();
    const before = notes(s);
    const rows = s.patterns[0].channels[0].rows;
    const first = rows.findIndex((x) => x.note);
    const r = rows.findIndex((x, i) => i > first && !x.note);
    const note = rows[first].note;
    expect(r).toBeGreaterThan(first);
    const { out, back } = typeAndReload(s, 0, 0, r, note);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBeGreaterThan(load().byteLength);
    expect(back.patterns[0].channels[0].rows[r].note).toBe(note);
    expect(onlyAdded(before, notes(back), note)).toBeGreaterThanOrEqual(1);
  });

  it('a note on the last grid row of a voice that ends early is placed and reads back', () => {
    const s = fresh();
    const last = s.patterns.length - 1;
    const lastNote = (c: number) => s.patterns.flatMap((p, pi) => p.channels[c].rows.map((x, ri) => (x.note ? pi * 64 + ri : -1))).reduce((a, b) => Math.max(a, b), -1);
    const c = [0, 1, 2, 3].reduce((a, b) => (lastNote(b) < lastNote(a) ? b : a));
    const r = s.patterns[last].length - 1;
    expect(lastNote(c)).toBeLessThan(last * 64 + r);
    const note = notes(s).flat(2).find((n) => n > 0)!;
    const before = notes(s);
    const { out, back } = typeAndReload(s, last, c, r, note);
    expect(out.unplaced).toEqual([]);
    expect(back.patterns[last].channels[c].rows[r].note).toBe(note);
    onlyAdded(before, notes(back), note);
  });

  it('a changed note is written in place: same size, every play of its byte shows it', () => {
    const s = fresh();
    const L = s.uadePatternLayout!;
    const rows = s.patterns[0].channels[0].rows;
    const r = rows.findIndex((x) => x.note);
    const old = rows[r].note;
    const note = notes(s).flat(2).find((n) => n > 0 && n !== old)!;
    const at = L.getCellFileOffset!(0, r, 0);
    const { out, back } = typeAndReload(s, 0, 0, r, note);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(load().byteLength);
    back.patterns.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((x, ri) => {
      if (L.getCellFileOffset!(pi, ri, ci) === at) expect(x.note).toBe(note);
    })));
  });
});
