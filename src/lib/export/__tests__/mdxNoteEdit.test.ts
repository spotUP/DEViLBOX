// MDX export (owner 2026-12-15, nativeExportRouter 'mdx'): unedited = the source file; a note edit rewrites the note byte in place.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { baselineOf, extraBaselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const FILE = path.resolve(__dirname, '../../../../public/data/songs/mdx/1943kaia.mdx');

async function load(bytes: Uint8Array, name = '1943kaia.mdx') {
  const song = await parseModuleToSong(new File([bytes.slice()], name));
  setGridBaseline(baselineOf(song.patterns), extraBaselineOf(song.patterns));
  return song;
}

describe('MDX 1943kaia.mdx', () => {
  const orig = new Uint8Array(readFileSync(FILE));

  it('unedited export is the source file', async () => {
    const r = await exportNativeSong(await load(orig));
    expect(r?.filename.endsWith('.mdx')).toBe(true);
    expect([...r!.data]).toEqual([...orig]);
  }, 60_000);

  it('a note edit round-trips and changes only its note byte', async () => {
    const song = await load(orig);
    // First note cell on channel 1 the layout has a byte for.
    let at: { p: number; row: number } | null = null;
    for (let p = 0; p < song.patterns.length && !at; p++) {
      const rows = song.patterns[p].channels[0].rows;
      for (let row = 0; row < rows.length; row++) {
        const n = rows[row].note;
        if (n > 36 && n < 96 && song.uadePatternLayout!.getCellFileOffset!(p, row, 0) >= 0) { at = { p, row }; break; }
      }
    }
    expect(at).not.toBeNull();
    const cell = song.patterns[at!.p].channels[0].rows[at!.row];
    const edited = cell.note + 1;
    const offset = song.uadePatternLayout!.getCellFileOffset!(at!.p, at!.row, 0);
    cell.note = edited;
    const r = await exportNativeSong(song);
    expect(r?.warnings).toEqual([]);
    const diff = [...r!.data].flatMap((b, i) => (b !== orig[i] ? [i] : []));
    expect(r!.data.length).toBe(orig.length);
    expect(diff).toEqual([offset]);
    const back = await load(new Uint8Array(r!.data));
    expect(back.patterns[at!.p].channels[0].rows[at!.row].note).toBe(edited);
  }, 60_000);

  // Parser fixes checked against MDXmini mdxfile.c / mdxmml_ym2151.c (vendored, wasm/chip-players/mdxmini-wasm/src).
  it('reads the big-endian header: track A first note is the 0xB4 at 0x68 (o3 g+, grid G#-3)', async () => {
    // 0x4C: voice offset 0x0BC8, track A offset 0x0014 -> 0x60: FF EF FB 80 FD 00 FD 01 B4 46. The old little-endian
    // read landed in the offset table and placed "notes" on non-note bytes.
    const song = await load(orig);
    const rows = song.patterns[0].channels[0].rows;
    const row = rows.findIndex((r) => r.note > 0 && r.note < 97);
    expect(song.uadePatternLayout!.getCellFileOffset!(0, row, 0)).toBe(0x68);
    expect(rows[row].note).toBe(0xB4 - 0x80 + 4);
    expect(song.numChannels).toBe(9);
  }, 60_000);

  it('every placed cell address is a note command byte (0x80-0xDF)', async () => {
    const song = await load(orig);
    const L = song.uadePatternLayout!;
    let placed = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((_, ri) => {
      const o = L.getCellFileOffset!(pi, ri, ci);
      if (o < 0) return;
      placed++;
      expect(orig[o]).toBeGreaterThanOrEqual(0x80);
      expect(orig[o]).toBeLessThanOrEqual(0xDF);
    })));
    expect(placed).toBeGreaterThan(400);
  }, 60_000);

  it('0x80 is the note o0 d+ (not a rest) and the top grid note encodes to 0xDC (no clamp)', async () => {
    const L = (await load(orig)).uadePatternLayout!;
    expect(L.decodeCell!(new Uint8Array([0x80])).note).toBe(4); // D#-0
    expect(L.encodeCell!({ ...L.decodeCell!(new Uint8Array([0x80])), note: 4 }, new Uint8Array([0xB4]))[0]).toBe(0x80);
    expect(L.encodeCell!({ ...L.decodeCell!(new Uint8Array([0x80])), note: 96 }, new Uint8Array([0xB4]))[0]).toBe(0xDC);
    expect(L.decodeCell!(new Uint8Array([0xDC])).note).toBe(96);
  }, 60_000);
});
