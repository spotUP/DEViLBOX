/**
 * ProTracker 2.3FC (by PSK) sample colours: a MOD ending in a "PSKc" chunk
 * loads them as instrument colours, and an export writes them back. A MOD with
 * no colours exports with no chunk.
 * Fixtures: PT2.3FC's own palette templates (src/lib/import/__tests__/fixtures/pt23fc).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseMODFile } from '../MODParser';
import { exportSongToMOD } from '@lib/export/modExport';

const DIR = join(process.cwd(), 'src/lib/import/__tests__/fixtures/pt23fc');
const load = (name: string) => {
  const b = readFileSync(join(DIR, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const tail = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const colorsOf = (song: Awaited<ReturnType<typeof parseMODFile>>) =>
  Object.fromEntries(song.instruments.filter((i) => i.color).map((i) => [i.id, i.color]));

describe('PT2.3FC PSKc colours', () => {
  it('reads each palette template', async () => {
    const c64 = colorsOf(await parseMODFile(load('pt23fc_pal_c64.mod'), 'c64.mod'));
    expect(c64[1]).toBe('#666666');
    expect(c64[2]).toBe('#888888');
    expect(c64[5]).toBe('#994444');
    expect(c64[3]).toBe('#aaaaaa');
    // Sample 13 equals the default (0x087C): no own colour.
    expect(c64[13]).toBeUndefined();
    for (const name of ['pt23fc_pal_fantasy.mod', 'pt23fc_pal_nanner.mod']) {
      const colors = colorsOf(await parseMODFile(load(name), name));
      expect(Object.keys(colors).length).toBeGreaterThan(10);
      for (const c of Object.values(colors)) expect(c).toMatch(/^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/);
    }
  });

  it('sets no colours when the file has no chunk', async () => {
    const song = await parseMODFile(load('pt23fc_color_tester.mod'), 'tester.mod');
    expect(song.instruments.some((i) => i.color)).toBe(false);
  });

  it('round-trips colours through export and import', async () => {
    const song = await parseMODFile(load('pt23fc_pal_c64.mod'), 'c64.mod');
    const before = colorsOf(song);
    const out = await tail((await exportSongToMOD(song)).blob);
    expect(String.fromCharCode(...out.subarray(out.length - 68, out.length - 64))).toBe('PSKc');
    const again = await parseMODFile(out.buffer as ArrayBuffer, 'c64.mod');
    expect(colorsOf(again)).toEqual(before);
  });

  it('reads 0xFFFF entries as no colour (Party Music)', async () => {
    const song = await parseMODFile(load('party_music_col.mod'), 'party.mod');
    const colors = colorsOf(song);
    expect(colors[1]).toBe('#44bbff'); // 0x04BF
    for (const id of [8, 10, 12, 16, 31]) expect(colors[id]).toBeUndefined(); // 0xFFFF
  });

  it('colours empty samples used as note-less fade cells (Electro Lisa)', async () => {
    const song = await parseMODFile(load('electro_lisa_col.mod'), 'lisa.mod');
    const colors = colorsOf(song);
    expect(colors[2]).toBeUndefined(); // 0xFFFF
    const ramp = ['#225588', '#113355', '#112233', '#001111', '#aa8800', '#776600', '#443300', '#221100', '#883333', '#662222', '#441111', '#220000'];
    ramp.forEach((c, i) => {
      const inst = song.instruments.find((x) => x.id === 16 + i);
      expect(inst?.name).toBe('');
      expect(inst?.color).toBe(c);
    });
  });

  it('writes an unedited chunk back byte-exact and an edit into it', async () => {
    for (const name of ['party_music_col.mod', 'electro_lisa_col.mod', 'pt23fc_pal_nanner.mod']) {
      const buf = new Uint8Array(load(name));
      const song = await parseMODFile(buf.slice().buffer, name);
      const out = await tail((await exportSongToMOD(song)).blob);
      expect(out.subarray(out.length - 68)).toEqual(buf.subarray(buf.length - 68));
    }
    const song = await parseMODFile(load('electro_lisa_col.mod'), 'lisa.mod');
    song.instruments.find((x) => x.id === 2)!.color = '#ff0000';
    song.instruments.find((x) => x.id === 16)!.color = undefined;
    const again = await parseMODFile((await tail((await exportSongToMOD(song)).blob)).buffer as ArrayBuffer, 'lisa.mod');
    const colors = colorsOf(again);
    expect(colors[2]).toBe('#ff0000');
    expect(colors[16]).toBeUndefined();
    expect(colors[17]).toBe('#113355');
  });

  it('writes no chunk when no instrument has a colour', async () => {
    const buf = load('pt23fc_color_tester.mod');
    const song = await parseMODFile(buf, 'tester.mod');
    const out = await tail((await exportSongToMOD(song)).blob);
    expect(out).toEqual(new Uint8Array(buf));
  });
});
