/**
 * Eight editable formats drew the grid out of step with the sound: their worklets posted no position, so the grid ran on
 * the tracker's clock while the replayer kept its own. Each worklet posts its player's own row now. Real worklets and
 * WASM, whole songs: every row the grid walk plays is reported, in that order, a constant time after the grid's clock.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs, loadSharedWorkletScripts, inlineWorkletImports, ROOT, type WorkletMsg, type WorkletProc } from './workletHarness';
import { readFileSync } from 'node:fs';
import { songRowTimeline } from '@/engine/dj/songRowTimeline';
import { gridStartFrame } from '@/engine/replayer/gridStartFrame';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';
import { parseFaceTheMusicFile } from '@/lib/import/formats/FaceTheMusicParser';
import { parseQuadraComposerFile } from '@/lib/import/formats/QuadraComposerParser';
import { parseProTracker4File } from '@/lib/import/formats/ProTracker4Parser';
import { parseOrganyaFile } from '@/lib/import/formats/OrganyaParser';
import { decodeOrganyaModule } from '@/lib/import/formats/organyaGrid';
import { parsePiyoPiyoFile, readPiyoPiyoHeader } from '@/lib/import/formats/PiyoPiyoParser';
import { parseSteveTurnerFile } from '@/lib/import/formats/SteveTurnerParser';
import { parseArtOfNoiseFile } from '@/lib/import/formats/ArtOfNoiseParser';

const RATE = 48000;
const BLOCK = 128;
interface Report { type?: string; frame: number; songPos: number; row: number }
type Parse = (buffer: ArrayBuffer, name: string) => TrackerSong | null | Promise<TrackerSong | null>;
interface Engine { dir: string; stem: string; parse: Parse; load?: (buffer: ArrayBuffer) => object }

/** The Emscripten glue made loadable in a worklet scope (as the engines' own transforms do). */
const loadable = (c: string) => c
  .replace(/import\.meta\.url/g, "'.'").replace(/export\s+default\s+\w+;?/g, '')
  .replace(/self\.location\.href/g, "'.'")
  .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
  .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
  .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
  .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');

const ENGINES: Record<string, Engine> = {
  deltamusic2: { dir: 'deltamusic2', stem: 'DeltaMusic2', parse: (b, n) => parseDeltaMusic2File(new Uint8Array(b), n) },
  facethemusic: { dir: 'facethemusic', stem: 'FaceTheMusic', parse: (b, n) => parseFaceTheMusicFile(new Uint8Array(b), n) },
  quadracomposer: { dir: 'quadracomposer', stem: 'QuadraComposer', parse: parseQuadraComposerFile },
  protracker4: { dir: 'protracker4', stem: 'ProTracker4', parse: parseProTracker4File },
  organya: {
    dir: 'organya', stem: 'Organya', parse: parseOrganyaFile,
    // As OrganyaEngine sends it
    load: (b) => { const m = decodeOrganyaModule(new Uint8Array(b))!; return { ticksPerRow: m.zoom, patterns: m.patterns }; },
  },
  piyopiyo: { dir: 'piyopiyo', stem: 'PiyoPiyo', parse: parsePiyoPiyoFile },
  steveturner: { dir: 'steveturner', stem: 'SteveTurner', parse: parseSteveTurnerFile },
  artofnoise: { dir: 'artofnoise', stem: 'ArtOfNoise', parse: (b, n) => parseArtOfNoiseFile(new Uint8Array(b), n) },
};

/** PiyoPiyo has no WASM for the harness to start: the worklet alone, with silent drums. */
async function startPiyoPiyo(): Promise<{ proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] }> {
  let Processor!: new () => WorkletProc;
  const posted: WorkletMsg[] = [];
  const base = class { port = { postMessage: (m: WorkletMsg) => posted.push(m), onmessage: null as ((e: { data: unknown }) => void) | null }; };
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentTime',
    inlineWorkletImports(readFileSync(`${ROOT}/public/piyopiyo/PiyoPiyo.worklet.js`, 'utf8'), 'piyopiyo'))(base, (_n: string, c: new () => WorkletProc) => { Processor = c; }, RATE, 0);
  const proc = new Processor();
  const port = (proc as unknown as InstanceType<typeof base>).port;
  const send = async (m: unknown) => { port.onmessage!({ data: m }); };
  await send({ type: 'init', sampleRate: RATE, drums: {} });
  return { proc, send, posted };
}

async function play(engine: Engine, file: string, seekFrame: number, wantReports: number, maxSeconds: number): Promise<Report[]> {
  loadSharedWorkletScripts();
  const { proc, send, posted } = engine.dir === 'piyopiyo' ? await startPiyoPiyo() : await startWorklet(engine.dir, engine.stem, loadable);
  const moduleData = songBuffer(file);
  await send({ type: 'loadModule', moduleData, ...engine.load?.(moduleData) });
  if (seekFrame > 0) await send({ type: 'seekFrames', frame: seekFrame });
  await send({ type: 'play' });
  posted.length = 0;
  const out = stereoOutputs(37);
  const reports: Report[] = [];
  for (let b = 0; b < (maxSeconds * RATE) / BLOCK && reports.length < wantReports; b++) {
    proc.process([], out);
    for (const m of posted.splice(0) as unknown as Report[]) if (m.type === 'position') reports.push({ frame: b * BLOCK, songPos: m.songPos, row: m.row });
  }
  return reports;
}

const SONGS = 'public/data/songs';
const CASES: [keyof typeof ENGINES, string][] = [
  ['deltamusic2', 'delta-music-2/anthrox_intro.dm2'], ['deltamusic2', 'delta-music-2/asperity megademo 3.dm2'],
  ['facethemusic', 'face-the-music/rock.ftm'], ['facethemusic', 'face-the-music/staticoscillations.ftm'],
  ['quadracomposer', 'quadra-composer/poison.emod'], ['quadracomposer', 'quadra-composer/synth_corn.emod'],
  ['protracker4', 'mod/libpt4-pt4x_40.mod'],
  ['organya', 'organya/cave_story_-_42_-_xxxx.org'], ['organya', 'organya/obj0640-1.org'],
  ['piyopiyo', 'studio-pixel---piyopiyo/obj0176-1.pmd'],
  ['steveturner', 'steve-turner/offroad.jpo'], ['steveturner', 'steve-turner/paradroid90.jpo'], ['steveturner', 'steve-turner/rainbow islands.jpo'],
  ['artofnoise', 'art-of-noise/action_section.aon'], ['artofnoise', 'art-of-noise/inside.blipp.aon'],
];

describe('a grid whose engine kept its position to itself stays on the row that is heard', { timeout: 300_000 }, () => {
  it.each(CASES)('%s: %s reports every row the grid plays', async (key, path) => {
    const engine = ENGINES[key]!;
    const file = `${SONGS}/${path}`;
    const song = (await engine.parse(songBuffer(file), path.split('/').pop()!))!;
    const grid = songRowTimeline(song);
    const n = grid.timesMs.length;
    const reports = await play(engine, file, 0, n, grid.endMs / 1000 * 1.5 + 5);
    const lag = reports.slice(0, n).map((r, i) => r.frame / 48 - grid.timesMs[i]!);
    console.log(`[sync] ${path}: ${n} rows, ${reports.length} reports, ${(grid.endMs / 1000).toFixed(1)} s, sound after the grid clock ms: first ${lag[0]?.toFixed(1)}, last ${lag.at(-1)?.toFixed(1)}, min ${Math.min(...lag).toFixed(1)}, max ${Math.max(...lag).toFixed(1)}`);
    const rows = Array.from(grid.songPos, (p, i) => `${p}:${grid.pattPos[i]}`);
    // PiyoPiyo's grid shows every record of the file; the player goes from the header's repeat end back to its start
    // (obj0176-1: record 240 of 256 to record 0), so the records past it never sound.
    const h = key === 'piyopiyo' ? readPiyoPiyoHeader(new Uint8Array(songBuffer(file))) : null;
    const heard = h ? rows.map((_, i) => rows[i < h.repeatEnd ? i : h.repeatStart + (i - h.repeatEnd) % (h.repeatEnd - h.repeatStart)]) : rows;
    expect(reports.map((r) => `${r.songPos}:${r.row}`)).toEqual(heard);
  });

  // The tempo was rounded to a whole BPM (or to 20 ms steps): the grid ran 245 ms ahead after 30 s of obj0176-1.
  it.each(CASES.filter(([key]) => ['organya', 'piyopiyo', 'steveturner'].includes(key)))('%s: %s keeps the grid on the sound for 30 seconds and more', async (key, path) => {
    const engine = ENGINES[key]!;
    const file = `${SONGS}/${path}`;
    const song = (await engine.parse(songBuffer(file), path.split('/').pop()!))!;
    const rowMs = 2500 * song.initialSpeed / song.initialBPM; // one tempo for the whole song, also past its loop
    const n = Math.ceil(31_000 / rowMs) + 1;
    const reports = await play(engine, file, 0, n, 40);
    expect(reports).toHaveLength(n);
    const lag = reports.map((r, i) => r.frame / 48 - i * rowMs);
    const drift = lag.map((l) => l - lag[0]!);
    console.log(`[drift] ${path}: ${n} rows, ${(reports.at(-1)!.frame / RATE).toFixed(1)} s, last ${drift.at(-1)!.toFixed(1)} ms, min ${Math.min(...drift).toFixed(1)}, max ${Math.max(...drift).toFixed(1)}`);
    // One player tick (10 ms, Steve Turner) plus one render block.
    expect(Math.max(...drift.map(Math.abs))).toBeLessThan(10 + 1000 * BLOCK / RATE);
  });

  it('facethemusic: a set bit in the mute byte is a voice the player runs, a clear bit is silent', async () => {
    const peak = async (muteByte: number): Promise<number> => {
      const { proc, send } = await startWorklet('facethemusic', 'FaceTheMusic', loadable);
      const moduleData = songBuffer(`${SONGS}/face-the-music/rock.ftm`);
      new Uint8Array(moduleData)[11] = muteByte;
      await send({ type: 'loadModule', moduleData });
      await send({ type: 'play' });
      const out = stereoOutputs(37);
      let max = 0;
      for (let b = 0; b < 5 * RATE / BLOCK; b++) { proc.process([], out); for (const s of out[0]![0]!) max = Math.max(max, Math.abs(s)); }
      return max;
    };
    loadSharedWorkletScripts();
    expect(await peak(0xFF)).toBeGreaterThan(0.01);
    expect(await peak(0x00)).toBe(0);
  });

  it.each([
    ['deltamusic2', 'delta-music-2/anthrox_intro.dm2', 1], ['facethemusic', 'face-the-music/rock.ftm', 1],
    ['quadracomposer', 'quadra-composer/poison.emod', 1],
    ['protracker4', 'mod/libpt4-pt4x_40.mod', 0], // a song of one position
  ] as [keyof typeof ENGINES, string, number][])('%s: a start at a row plays that row, not the one before it', async (key, path, songPos) => {
    const engine = ENGINES[key]!;
    const file = `${SONGS}/${path}`;
    const song = (await engine.parse(songBuffer(file), path.split('/').pop()!))!;
    const [first] = await play(engine, file, gridStartFrame(song, songPos, 5, RATE)!, 1, 1);
    expect(first).toMatchObject({ frame: 0, songPos, row: 5 });
  });
});
