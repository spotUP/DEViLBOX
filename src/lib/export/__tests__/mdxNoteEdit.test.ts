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
});
