/**
 * .pt3 export writes the song back to its own module: unedited it is byte-identical (every song in the corpus), and a
 * note, volume or effect edited in the grid (an effect also in an empty cell) survives export + re-import with every
 * other cell unchanged.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { songBuffer, ROOT } from '@/engine/__tests__/workletHarness';
import { parseZxtuneFile } from '@/lib/import/formats/ZxtuneParser';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';

const createPt3 = async () => (await import('../../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
const NAME = 'D-Juice_-_Plaintive__1999_.pt3';
const SONGS = [
  'brightentayle_-_Penguin_Adventure_Forest_Path__2014___3BM_OpenAir_2014__7_.pt3',
  NAME,
  'Moran_-_Прострация__prostration___2014___DiHalt_2014__8_.pt3',
  'nodeus_-_GoTaY__2014___3BM_OpenAir_2014__11_.pt3',
  'nq_-_Ninja_Level_Completed__2013_.pt3',
];
type Song = Awaited<ReturnType<typeof parseZxtuneFile>>;
const gridOf = (s: Song) => s.patterns.map((p) => p.channels.slice(0, 3).map((c) => c.rows.map((x) =>
  [x.note, x.instrument, x.volume, x.effTyp, x.eff, x.effTyp2, x.eff2].map((v) => v ?? 0))));
/** export `song`, re-import, and expect the re-imported grid to be the edited grid. */
async function roundTrip(name: string, song: Song) {
  const r = await exportNativeSong(song);
  expect(r!.warnings).toEqual([]);
  const again = await parseZxtuneFile(name, bytes(r!.data).slice().buffer, createPt3);
  expect(gridOf(again)).toEqual(gridOf(song));
  return bytes(r!.data);
}
const bytes = (d: Blob | Uint8Array | ArrayBuffer) => d instanceof Uint8Array ? d : new Uint8Array(d as ArrayBuffer);

describe('PT3 export', () => {
  it.each(SONGS)('unedited %s exports byte-exact', async (name) => {
    const raw = songBuffer(`public/data/songs/pt3/${name}`);
    const song = await parseZxtuneFile(name, raw.slice(0), createPt3);
    const r = await exportNativeSong(song);
    expect(r?.filename.endsWith('.pt3')).toBe(true);
    expect([...bytes(r!.data)]).toEqual([...new Uint8Array(raw)]);
  });

  it('routes to .pt3 without the import-time byte offsets (the live song carries only the module)', async () => {
    const raw = songBuffer(`public/data/songs/pt3/${NAME}`);
    const { pt3NoteOffsets: _n, pt3SampleOffsets: _s, pt3OrnamentOffsets: _o, ...live } = await parseZxtuneFile(NAME, raw.slice(0), createPt3);
    const r = await exportNativeSong(live);
    expect(r?.filename.endsWith('.pt3')).toBe(true);
    expect([...bytes(r!.data)]).toEqual([...new Uint8Array(raw)]);
  });

  it.each(SONGS)('an edited volume in %s survives export + re-import', async (name) => {
    const song = await parseZxtuneFile(name, songBuffer(`public/data/songs/pt3/${name}`), createPt3);
    const level = (v: number) => 0x10 + Math.floor((v * 64 + 7) / 15);  // PT3 volume v in the grid
    const at = song.patterns.flatMap((p, pattern) => p.channels.slice(0, 3).flatMap((c, channel) => c.rows.flatMap((x, row) =>
      x.note > 0 && x.note < 97 && x.volume !== level(7) ? [{ pattern, row, channel }] : [])))[0];
    const rows = song.patterns[at.pattern].channels[at.channel].rows;
    rows[at.row] = { ...rows[at.row], volume: level(7) };
    await roundTrip(name, song);
  });

  it.each(SONGS)('an effect added to an empty cell in %s survives export + re-import', async (name) => {
    const song = await parseZxtuneFile(name, songBuffer(`public/data/songs/pt3/${name}`), createPt3);
    const at = song.patterns.flatMap((p, pattern) => p.channels.slice(0, 3).flatMap((c, channel) => c.rows.flatMap((x, row) =>
      row > 0 && !x.note && !x.volume && !x.effTyp && !x.effTyp2 ? [{ pattern, row, channel }] : [])))[0];
    const rows = song.patterns[at.pattern].channels[at.channel].rows;
    rows[at.row] = { ...rows[at.row], effTyp: 0x0F, eff: 3 };  // PT3 delay (speed) 3
    const out = await roundTrip(name, song);
    expect(out.length).toBeGreaterThan(0);
  });

  it('an edited note survives export + re-import', async () => {
    const song = await parseZxtuneFile(NAME, songBuffer(`public/data/songs/pt3/${NAME}`), createPt3);
    const hits = song.pt3NoteOffsets!.flatMap((rows, pattern) => rows.flatMap((cols, row) => cols.flatMap((off, channel) => {
      const n = song.patterns[pattern].channels[channel].rows[row].note;
      return off >= 0 && n > 0 && n < 90 ? [{ pattern, row, channel, n }] : [];
    })));
    const { pattern, row, channel, n } = hits[0];
    song.patterns[pattern].channels[channel].rows[row] = { ...song.patterns[pattern].channels[channel].rows[row], note: n + 2 };
    const r = await exportNativeSong(song);
    const out = bytes(r!.data);
    const again = await parseZxtuneFile(NAME, out.slice().buffer, createPt3);
    expect(again.patterns[pattern].channels[channel].rows[row].note).toBe(n + 2);
    const cellsOf = (s: typeof song) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => x.note)));
    expect(cellsOf(again)).toEqual(cellsOf(song));
  });
});
