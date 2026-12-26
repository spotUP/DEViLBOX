/** An Amiga Hybrid song, new, edited or made from a module, is the same file after load, save, load and save. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { describeAmigaHybrid, getAmigaHybridWasm, readHybridSample } from '@/lib/import/formats/amigaHybridWasm';
import { doubleHybridSamples, exportAmigaHybrid, exportSongAsHybrid } from '../AmigaHybridExporter';

let restoreFetch = (): void => {};
beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
afterAll(() => { restoreFetch(); setGridBaseline(null); });

const read = (path: string): Uint8Array => new Uint8Array(readFileSync(resolve(__dirname, '../../../..', path)));
const load = async (b: Uint8Array): ReturnType<typeof parseAmigaHybridFile> => {
  const song = await parseAmigaHybridFile(b.slice().buffer, 'song.hyb');
  setGridBaseline(baselineOf(song.patterns)); // as applySong does: the exporter writes the cells that differ from it
  return song;
};
const same = (a: Uint8Array, b: Uint8Array): void => expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);

/** Load, save, load, save: the file, and the grid the app shows of it. */
async function roundTrip(file: Uint8Array): Promise<void> {
  const song = await load(file), saved = await exportAmigaHybrid(song);
  expect(saved.warnings).toEqual([]);
  same(saved.data, file);
  const back = await load(saved.data);
  expect(back.patterns.map((p) => p.channels.map((c) => c.rows))).toEqual(song.patterns.map((p) => p.channels.map((c) => c.rows)));
  same((await exportAmigaHybrid(back)).data, file);
}

describe('Amiga Hybrid round trip', { timeout: 60_000 }, () => {
  it.each(['public/templates/amigaHybrid.hyb', 'public/data/songs/amiga-hybrid/test-song-effects.hyb', 'public/data/songs/amiga-hybrid/awake.hyb'])('%s', (path) => roundTrip(read(path)));

  it('a new song with notes typed in, and a second pattern', async () => {
    const song = await load(read('public/templates/amigaHybrid.hyb'));
    Object.assign(song.patterns[0].channels[0].rows[2], { note: 40, instrument: 1, effTyp: 0x16, eff: 0, eff2: 0x48 });
    song.patterns.push(structuredClone(song.patterns[0]));
    song.songPositions.push(song.patterns.length - 1);
    const saved = await exportAmigaHybrid(song);
    expect(saved.warnings).toEqual([]);
    const back = await load(saved.data);
    expect(back.songPositions).toEqual(song.songPositions);
    expect(back.patterns[back.patterns.length - 1].channels[0].rows[2]).toMatchObject({ note: 40, instrument: 1, effTyp: 0x16, eff2: 0x48 });
    await roundTrip(saved.data);
  });

  it('a module saved as .hyb, then edited', async () => {
    const made = await exportSongAsHybrid(await parseMODFile(read('src/__tests__/fixtures/mortimer-twang-suggestive-vibes.mod').slice().buffer, 'vibes.mod'));
    expect(made.filename).toMatch(/\.hyb$/);
    await roundTrip(made.data);
    const song = await load(made.data);
    Object.assign(song.patterns[0].channels[3].rows[5], { note: 61, instrument: 1, volume: 0, effTyp: 0x17, eff: 0, eff2: 4 });
    const edited = await exportAmigaHybrid(song);
    expect(edited.warnings).toEqual([]);
    expect(Buffer.from(edited.data).equals(Buffer.from(made.data))).toBe(false);
    await roundTrip(edited.data);
  });

  it('samples at twice their rate, and a warning when none can be', async () => {
    const m = await getAmigaHybridWasm();
    const made = { data: read('public/data/songs/amiga-hybrid/awake.hyb'), warnings: [] };
    const doubled = await doubleHybridSamples(made);
    expect(doubled.warnings).toEqual([]);
    const samples = (file: Uint8Array) => Array.from({ length: describeAmigaHybrid(m, file).instruments }, (_, i) => readHybridSample(m, file, i + 1)).filter((s) => s.data.length && s.rate);
    const [was, now] = [samples(made.data), samples(doubled.data)];
    expect(now.map((s) => [s.rate, s.data.length])).toEqual(was.map((s) => (s.rate < 32768 ? [s.rate * 2, s.data.length * 2] : [s.rate, s.data.length])));
    expect(now.some((s, i) => s.rate === was[i].rate * 2)).toBe(true);
    await roundTrip(doubled.data);
    const template = { data: read('public/templates/amigaHybrid.hyb'), warnings: [] };
    expect((await doubleHybridSamples(template)).warnings).toHaveLength(1);
  });
});
