import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseForgottenWorldsFile } from '@/lib/import/formats/ForgottenWorldsParser';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { setGridBaseline, baselineOf, extraBaselineOf } from '@/lib/song/gridBaseline';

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

describe('Forgotten Worlds note on an empty row', () => {
  it('a note on a command row of a sub-pattern is put in before that command; nothing else moves', () => {
    const s = fresh();
    const before = notes(s);
    const rows = s.patterns[1].channels[0].rows;
    const r = rows.findIndex((x, i) => i > 0 && !x.note && (x.period ?? 0) >= 0x80 && (x.period ?? 0) < 0x100);
    const note = rows.find((x) => x.note)!.note;
    expect(r).toBeGreaterThan(0);
    const { out, back } = typeAndReload(s, 1, 0, r, note);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBeGreaterThan(load().byteLength);
    // The stream gains the note and its length byte at r; every other stream and pattern reads as before.
    const want = before.map((pat) => pat.map((c) => [...c]));
    want[1][0].splice(r, 0, note, 0);
    const got = notes(back);
    expect(got[1][0].slice(0, want[1][0].length)).toEqual(want[1][0]);
    expect(got.filter((_, p) => p !== 1)).toEqual(want.filter((_, p) => p !== 1));
  });

  it('a note on a voice row past the stream end is padded with rests and put in before the closing byte', () => {
    const s = fresh();
    const lens = s.patterns[0].channels.map((c) => c.rows.reduce((last, x, i) => ((x.period ?? 0) > 0 ? i + 1 : last), 0));
    const c = lens.findIndex((n) => n + 2 < s.patterns[0].length);
    expect(c, "a voice shorter than pattern 0").toBeGreaterThanOrEqual(0);
    const r = lens[c] - 1 + 2; // the closing byte's row plus one rest
    const note = notes(s).flat(2).find((n) => n > 0)!;
    const { out, back } = typeAndReload(s, 0, c, r, note);
    expect(out.unplaced).toEqual([]);
    expect(back.patterns[0].channels[c].rows[r].note).toBe(note);
  });

  it('a note on an argument row (a note length) has no place and is reported, never written', () => {
    const s = fresh();
    const r = s.patterns[1].channels[0].rows.findIndex((x) => ((x.period ?? 0) & 0x100) !== 0);
    const { out } = typeAndReload(s, 1, 0, r, 32);
    expect(out.unplaced).toEqual([{ pattern: 1, row: r, channel: 0 }]);
    expect(Buffer.from(out.bytes).equals(Buffer.from(load()))).toBe(true);
  });
});
