/**
 * Sawteeth, MDXmini, Cpsycle, MaxTrax and aylet (PT3 and Sound Tracker): the pattern editor follows the music.
 *
 * These replayers posted no position, so the grid scrolled on the tracker scheduler's nominal tempo. Each wrapper now
 * reads the replayer's own clock and the worklet posts { type: 'position', songPos, row } on change. Held against the
 * importer's grid on a corpus song: the rows walk the grid without a gap from (0,0), and each is posted when the grid's
 * clock says it starts, for at least 20 s. The clock is initialSpeed ticks of 2.5 / BPM s, or the replayer's own where the
 * grid's header tempo is only rounded (MDX).
 */
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { ROOT, startWorklet, stereoOutputs, loadSharedWorkletScripts, songBuffer } from './workletHarness';
import { parseSawteethFile } from '@/lib/import/formats/SawteethParser';
import { mdxGridClock, parseMDXFile } from '@/lib/import/formats/MDXParser';
import { parseMaxTraxFile } from '@/lib/import/formats/MaxTraxParser';
import { parsePsycleFile } from '@/lib/import/formats/CpsycleParser';
import { parseAYFile } from '@/lib/import/formats/AYParser';
import { parseZxtuneFile } from '@/lib/import/formats/ZxtuneParser';
import { WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { installWasmNodeFetch } from '@/lib/import/__tests__/helpers/dwNodeFetch';

// The PT3 grid module loads by URL in the app; here from the repo.
vi.mock('@/engine/pt3/pt3EditWasm', async (original) => {
  const real = await original<typeof import('@/engine/pt3/pt3EditWasm')>();
  const create = async () => (await import('../../../public/pt3/Pt3Edit.js')).default({ locateFile: (f: string) => resolve(ROOT, 'public/pt3', f) });
  return { ...real, pt3Grid: (bytes: Uint8Array) => real.pt3Grid(bytes, create) };
});

const SONGS = 'public/data/songs/';
const RATE = 48000;
const BLOCK = 128;
const SECONDS = 22;

interface Case {
  name: string; dir: string; stem: string; file: string;
  parse: (b: ArrayBuffer, file: string) => Promise<TrackerSong> | TrackerSong;
  load: (b: ArrayBuffer, song: TrackerSong) => Record<string, unknown>;
  /** Farthest a row may be from the grid's clock, in frames. */
  slack: number;
  /** Frames of a row, where the replayer's differs from the grid header's nominal tempo. */
  rowFrames?: (b: ArrayBuffer) => number;
}

const withWasm = async <T>(dir: string, stem: string, run: () => Promise<T>): Promise<T> => {
  const restore = installWasmNodeFetch(dir, stem);
  try { return await run(); } finally { restore(); }
};
const module = (b: ArrayBuffer) => ({ type: 'loadModule', moduleData: b });
const pt3 = (file: string): Case => ({
  name: `PT3 (${file.slice(0, 12)})`, dir: 'aylet', stem: 'Aylet', file: `pt3/${file}`,
  parse: (b, f) => parseZxtuneFile(f, b),
  load: (_b, song) => module(song.ayFileData!), slack: 960 + BLOCK,
});

const CASES: Case[] = [
  ...['okolaNUKE.st', 'TEST-all-effects-okolaNUKE.st'].map((f): Case => ({
    name: `Sawteeth (${f})`, dir: 'sawteeth', stem: 'Sawteeth', file: `sawteeth/${f}`,
    parse: (b) => parseSawteethFile(new Uint8Array(b), f)!,
    load: (b, song) => ({ ...module(b), grid: WASM_ENGINES.find((d) => d.key === 'Sawteeth')!.getLoadArgs!(song)[0] }),
    slack: 960 + BLOCK,
  })),
  { name: 'MDXmini (1943kaia.mdx)', dir: 'mdxmini', stem: 'Mdxmini', file: 'mdx/1943kaia.mdx',
    parse: (b) => parseMDXFile(b), load: (b) => ({ ...module(b), grid: mdxGridClock(b) }), slack: 2 * BLOCK,
    // Tempo 239: a tick of (256 - 239) * 256 us, which MDXmini plays as whole samples; 12 ticks a row.
    rowFrames: () => 12 * Math.floor((256 - 239) * 1024 / 4e6 * RATE) },
  ...['8bit05.psy', 'acidate.psy'].map((f): Case => ({
    name: `Cpsycle (${f})`, dir: 'cpsycle', stem: 'Cpsycle', file: `psycle/${f}`,
    parse: (b) => withWasm('cpsycle', 'CpsycleEdit', () => parsePsycleFile(b, f)), load: module, slack: 2 * BLOCK })),
  ...['antmusic.mxtx', 'contraptionzack-march.mxtx'].map((f): Case => ({
    name: `MaxTrax (${f})`, dir: 'maxtrax', stem: 'Maxtrax', file: `maxtrax/${f}`,
    parse: (b) => parseMaxTraxFile(b, f), load: (b) => ({ type: 'load', buffer: b, score: 0 }), slack: 2400 })),
  { name: 'Sound Tracker (mega mix 1.strc)', dir: 'aylet', stem: 'Aylet', file: 'ay-strc/mega mix 1.strc',
    parse: (b, f) => withWasm('aylet', 'Aylet', () => parseAYFile(b, f)), load: module, slack: 960 + BLOCK },
  pt3('D-Juice_-_Plaintive__1999_.pt3'),
  pt3('brightentayle_-_Penguin_Adventure_Forest_Path__2014___3BM_OpenAir_2014__7_.pt3'),
];

interface Report { frame: number; songPos: number; row: number }

async function reports(c: Case, message: Record<string, unknown>): Promise<Report[]> {
  loadSharedWorkletScripts();
  const { proc, send, posted } = await startWorklet(c.dir, c.stem);
  // The MaxTrax worklet starts its wasm without handing out the promise.
  await vi.waitFor(() => { if (!posted.some((m) => m.type === 'ready')) throw new Error('worklet not ready'); });
  await send(message);
  const out: Report[] = [];
  let seen = posted.length;
  for (let i = 0; i * BLOCK < SECONDS * RATE; i++) {
    proc.process([], stereoOutputs(2));
    for (; seen < posted.length; seen++) {
      const m = posted[seen] as { type?: string; songPos?: number; row?: number };
      if (m.type === 'position') out.push({ frame: i * BLOCK, songPos: m.songPos!, row: m.row! });
    }
  }
  return out;
}

describe('the pattern editor follows the replayer', () => {
  it.each(CASES)('$name posts each grid row when it sounds', async (c) => {
    const file = songBuffer(SONGS + c.file);
    const song = await c.parse(file, c.file.split('/')[1]);
    const got = await reports(c, c.load(file, song));
    const rowFrames = c.rowFrames?.(file) ?? song.initialSpeed * 2.5 / song.initialBPM * RATE;
    expect(got.length, 'rows posted').toBeGreaterThan(Math.min(SECONDS * RATE / rowFrames * 0.9, 40));
    expect([got[0].songPos, got[0].row]).toEqual([0, 0]);

    const walk: string[] = [], want: string[] = [];
    let pos = 0, row = 0, worst = 0;
    got.forEach((r, i) => {
      walk.push(`${r.songPos}:${r.row}`);
      want.push(`${pos}:${row}`);
      worst = Math.max(worst, Math.abs(r.frame - got[0].frame - i * rowFrames));
      if (++row >= song.patterns[song.songPositions[pos]].length) { row = 0; pos = pos + 1 < song.songPositions.length ? pos + 1 : song.restartPosition; }
    });
    console.log(`[playhead] ${c.name}: ${got.length} rows of ${rowFrames.toFixed(1)} frames, first at ${got[0].frame}, worst ${worst.toFixed(0)} frames, last at ${got.at(-1)!.frame}`);
    expect(walk).toEqual(want);
    expect(got[0].frame).toBeLessThan(RATE / 10);
    expect(got.at(-1)!.frame).toBeGreaterThan(20 * RATE - rowFrames);
    expect(worst).toBeLessThanOrEqual(c.slack);
  }, 120_000);

  it.each([
    ['Sawteeth', async () => (await import('@/engine/sawteeth/SawteethEngine')).SawteethEngine],
    ['Mdxmini', async () => (await import('@/engine/mdxmini/MdxminiEngine')).MdxminiEngine],
    ['Cpsycle', async () => (await import('@/engine/cpsycle/CpsycleEngine')).CpsycleEngine],
    ['MaxTrax', async () => (await import('@/engine/maxtrax/MaxTraxEngine')).MaxTraxEngine],
    ['Aylet', async () => (await import('@/engine/aylet/AyletEngine')).AyletEngine],
  ])('%s hands its position to the playhead', async (_name, load) => {
    expect(typeof (await load()).prototype.onPositionUpdate).toBe('function');
  });
});
