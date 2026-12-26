/**
 * Amiga Hybrid songs open away from the audio thread (owner 2026-12-26: "Halo has no sound", the second Play stayed silent).
 *
 * _hy_wasm_load renders wavetables and frozen instruments for about two seconds. On the audio thread macOS throttled it, the
 * audio context stood still for up to 116 s and every later Play waited behind it. A worker opens the song now and the
 * worklet takes over that instance's memory. The real wasm and worklet run here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AmigaHybridEngine } from '@/engine/amigahybrid/AmigaHybridEngine';
import { buildHybridSong, hybridWorkers, type HybridBuild, type HybridBuildRequest, type HybridWorker } from '@/engine/amigahybrid/hybridBuild';
import { ROOT, songBuffer, startWorklet, stereoOutputs } from './workletHarness';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));

const SONGS = 'public/data/songs/amiga-hybrid';
const HALO = `${SONGS}/cold-static-halo.hyb`, SMALL = `${SONGS}/test-song.hyb`, OTHER = `${SONGS}/test-song-effects.hyb`;
const wasm = readFileSync(resolve(ROOT, 'public/amiga-hybrid/AmigaHybrid.wasm'));
const assets = {
  wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer,
  jsCode: readFileSync(resolve(ROOT, 'public/amiga-hybrid/AmigaHybrid.js'), 'utf8'),
};
/** The worker's body, with no node in sight, as in a worker. */
async function built(request: HybridBuildRequest): Promise<HybridBuild | null> {
  const before = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  let answer: Promise<HybridBuild | null>;
  try { answer = buildHybridSong(request); } finally { Object.defineProperty(process, 'versions', before); }
  return answer;
}
const build = (path: string): Promise<HybridBuild | null> => built({ ...assets, song: songBuffer(path), sampleRate: 48000 });

type Worklet = Awaited<ReturnType<typeof startWorklet>>;
function heard({ proc }: Worklet, seconds: number): Float32Array {
  const all = new Float32Array(Math.ceil(seconds * 375) * 256), out = stereoOutputs(1);
  for (let at = 0; at < all.length; at += 256) {
    proc.process([], out);
    all.set(out[0][0], at);
    all.set(out[0][1], at + 128);
  }
  return all;
}
const peak = (x: Float32Array): number => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const opens = ({ proc }: Worklet) => vi.spyOn(proc.module as { _hy_wasm_load: () => number }, '_hy_wasm_load');

describe('a song a worker opened', () => {
  it('sounds sample for sample as one the worklet opens, without opening it on the audio thread', async () => {
    const here = await startWorklet('amiga-hybrid', 'AmigaHybrid'), there = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    await here.send({ type: 'loadModule', moduleData: songBuffer(HALO) });
    await there.send({ type: 'loadModule', moduleData: songBuffer(SMALL) }); // memory of another song is in the way
    heard(there, 1);
    const load = opens(there);
    await there.send({ type: 'loadModule', moduleData: songBuffer(HALO), build: await build(HALO) });
    expect(load).not.toHaveBeenCalled();
    const want = heard(here, 6);
    expect(peak(want)).toBeGreaterThan(0.05);
    expect(same(heard(there, 6), want)).toBe(true);
    expect(there.posted.filter((p) => p.type === 'error')).toEqual([]);
  }, 60000);

  it('keeps the muted tracks muted', async () => {
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    await w.send({ type: 'setMuteMask', mask: 0 });
    await w.send({ type: 'loadModule', moduleData: songBuffer(SMALL), build: await build(SMALL) });
    const muted = peak(heard(w, 2));
    await w.send({ type: 'setMuteMask', mask: 0xFFFFFFFF });
    expect(peak(heard(w, 2))).toBeGreaterThan(muted * 4 + 0.01);
  }, 60000);

  it('is opened by the worklet when what came does not fit', async () => {
    const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    const load = opens(w);
    await w.send({ type: 'loadModule', moduleData: songBuffer(SMALL), build: { ...(await build(SMALL))!, sampleRate: 44100 } });
    expect(load).toHaveBeenCalledTimes(1);
    expect(peak(heard(w, 2))).toBeGreaterThan(0.01);
  }, 60000);

  it('replaces a playing song that plays on until then', async () => {
    const here = await startWorklet('amiga-hybrid', 'AmigaHybrid'), there = await startWorklet('amiga-hybrid', 'AmigaHybrid');
    for (const w of [here, there]) { await w.send({ type: 'loadModule', moduleData: songBuffer(SMALL) }); heard(w, 1); }
    const load = opens(there);
    await there.send({ type: 'swapModule', moduleData: songBuffer(OTHER), askBuild: 7 });
    expect(there.posted.at(-1)).toEqual({ type: 'needsBuild', swap: 7 });
    expect(same(heard(there, 1), heard(here, 1))).toBe(true);
    await here.send({ type: 'swapModule', moduleData: songBuffer(OTHER) });
    await there.send({ type: 'swapModule', moduleData: songBuffer(OTHER), build: await build(OTHER) });
    expect(load).not.toHaveBeenCalled();
    expect(same(heard(there, 3), heard(here, 3))).toBe(true);
  }, 60000);
});

describe('AmigaHybridEngine', () => {
  type Posted = { type: string; build?: HybridBuild | null; askBuild?: number; moduleData?: ArrayBuffer };
  let posted: Posted[], workers: Array<HybridWorker & { ended: boolean; answer(): Promise<void> }>;
  let engine: AmigaHybridEngine & { workletNode: unknown; settleModuleLoad(): void };
  beforeEach(() => {
    posted = [];
    workers = [];
    vi.spyOn(AmigaHybridEngine.prototype as unknown as { initialize: () => void }, 'initialize').mockImplementation(() => {});
    Object.assign((AmigaHybridEngine as unknown as { cache: object }).cache, assets);
    hybridWorkers.make = () => {
      let request: HybridBuildRequest;
      const w = {
        ended: false, onmessage: null, onerror: null,
        postMessage: (r: HybridBuildRequest) => { request = r; },
        terminate() { this.ended = true; },
        async answer() { const data = await built(request); this.onmessage?.({ data } as MessageEvent<HybridBuild | null>); },
      } as HybridWorker & { ended: boolean; answer(): Promise<void> };
      workers.push(w);
      return w;
    };
    engine = new (AmigaHybridEngine as unknown as new () => typeof engine)();
    const post = (m: Posted): void => { posted.push(m); if (m.type === 'loadModule') engine.settleModuleLoad(); };
    Object.assign(engine, { _initPromise: Promise.resolve(), workletNode: { port: { postMessage: post }, disconnect() {} } });
  });
  afterEach(() => { hybridWorkers.make = null; vi.restoreAllMocks(); });
  /** A song no other test has opened: the last songs are kept across engines. */
  const own = (name: string): ArrayBuffer => {
    const bytes = new Uint8Array(songBuffer(SMALL));
    const label = `${name}                `.slice(0, 12);
    for (let i = 0; i < label.length; i++) bytes[bytes.length - 12 + i] ^= label.charCodeAt(i);
    return bytes.buffer;
  };
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

  it('sends the song opened, and the second Play opens nothing', async () => {
    const song = songBuffer(SMALL);
    const first = engine.loadTune(song);
    await tick();
    expect(posted).toEqual([]);
    await workers[0].answer();
    await first;
    expect(posted[0].build?.numbers.length).toBeGreaterThan(0);
    expect(workers[0].ended).toBe(true);
    await engine.loadTune(song.slice(0));
    expect(workers).toHaveLength(1);
    expect(posted[1].build).toBe(posted[0].build);
  });

  it('sends only the newest of two loads', async () => {
    const old = engine.loadTune(own('old')).catch((e: Error) => e.name);
    const newest = engine.loadTune(own('newest'));
    await tick();
    workers[1].onmessage?.({ data: null } as MessageEvent<null>);
    await newest;
    workers[0].onmessage?.({ data: null } as MessageEvent<null>);
    expect(await old).toBe('AbortError');
    expect(posted.map((p) => p.type)).toEqual(['loadModule']);
  });

  it('sends a swap after the load it edits', async () => {
    const load = engine.loadTune(own('load'));
    await tick();
    engine.swapModule(own('edit'));
    await tick();
    expect(posted).toEqual([]);
    workers[0].onmessage?.({ data: null } as MessageEvent<null>);
    await load;
    await tick();
    expect(posted.map((p) => p.type)).toEqual(['loadModule', 'swapModule']);
    expect(posted[1].askBuild).toBeGreaterThan(0);
  });
});
