// @vitest-environment happy-dom
/**
 * TurboSound register capture during real playback (DUAL-AY-REAL-CAPTURE).
 *
 * turboSoundSplit.test.ts proves the exporters split two AY chips from synthetic
 * batches. This test plays the real .fur songs through the real engine
 * (FurnaceDispatchEngine.startWithCoordinator) and the real worklet processor
 * (FurnaceDispatch.worklet.js) running the real FurnaceDispatch WASM, captures the
 * register writes the way the export dialog does, and checks that chip 0 and chip 1
 * arrive as two separate streams that S98, VGM and TAYM keep apart.
 *
 * Only the AudioWorklet boundary is replaced: the engine's port talks to the
 * processor's port in-process, and process() is called by hand, block by block.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { installFurnaceFileOpsWasm, readSong, repoRoot } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { batchesToRegisterWrites, type DispatchRegBatch } from '../dispatchRegCapture';
import { exportToVGM, type RegisterWrite } from '../VGMExporter';
import { exportToPSG, exportToTAYM } from '../PSGExporter';
import { exportToS98 } from '../S98Exporter';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@utils/audio-context', () => ({
  getDevilboxAudioContext: () => { throw new Error('no audio context under test'); },
  getNativeAudioNode: () => null,
}));

const RATE = 44100;
const BLOCK = 128;
const TOTAL_OUTPUTS = 1 + 4 + 32;   // FurnaceDispatchEngine: main + isolation slots + dub channels

type Port = { postMessage: (m: unknown) => void; onmessage: ((e: { data: unknown }) => void) | null };
type Processor = { port: Port; process: (i: unknown[], o: Float32Array[][], p: object) => boolean };

/** Load the real worklet file as an AudioWorkletGlobalScope would, and return a processor instance. */
function loadProcessor(toEngine: (m: unknown) => void): Processor {
  const g = globalThis as Record<string, unknown>;
  let Cls: (new () => Processor) | null = null;
  g.sampleRate = RATE;
  g.currentTime = 0;
  g.AudioWorkletProcessor = class {
    port: Port = { postMessage: (m) => queueMicrotask(() => toEngine(m)), onmessage: null };
  };
  g.registerProcessor = (_name: string, c: new () => Processor) => { Cls = c; };
  new Function(fs.readFileSync(path.join(repoRoot, 'public/furnace-dispatch/FurnaceDispatch.worklet.js'), 'utf8'))();
  // Emscripten glue in a jsdom window fetches the .wasm itself; hand it the bytes instead.
  const dir = path.join(repoRoot, 'public/furnace-dispatch');
  const factory = new Function('module', 'exports', 'define', 'require', '__dirname', '__filename',
    `${fs.readFileSync(path.join(dir, 'FurnaceDispatch.js'), 'utf8')}\nreturn createFurnaceDispatch;`)(
    undefined, undefined, undefined, createRequire(import.meta.url), dir, path.join(dir, 'FurnaceDispatch.js')) as (o: object) => Promise<unknown>;
  const wasm = fs.readFileSync(path.join(dir, 'FurnaceDispatch.wasm'));
  g.createFurnaceDispatch = (o: object) => factory({
    ...o,
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => {
      void WebAssembly.instantiate(wasm, imports).then((r) => done(r.instance, r.module));
      return {};
    },
  });
  if (!Cls) throw new Error('worklet did not register a processor');
  return new (Cls as new () => Processor)();
}

type Engine = {
  handleWorkletMessage: (m: unknown) => void;
  startWithCoordinator: (c: unknown, o: object) => Promise<{ started: boolean; cleanup?: () => void }>;
  startRegCapture: () => void;
  stopRegCapture: () => void;
  getRegCaptureBatches: () => DispatchRegBatch[];
};

let engine: Engine;
let proc: Processor;

beforeAll(async () => {
  installFurnaceFileOpsWasm();
  const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  engine = FurnaceDispatchEngine.getInstance() as unknown as Engine;
  proc = loadProcessor((m) => engine.handleWorkletMessage(m));
  const ready = new Promise<void>((resolve) => {
    const orig = engine.handleWorkletMessage.bind(engine);
    engine.handleWorkletMessage = (m) => { orig(m); if ((m as { type?: string }).type === 'ready') resolve(); };
  });
  proc.port.onmessage!({ data: { type: 'init', sampleRate: RATE } });
  await ready;
  // The engine's side of the bridge: its worklet node is the processor's port.
  const e = engine as unknown as Record<string, unknown>;
  e.workletNode = { port: { postMessage: (m: unknown) => queueMicrotask(() => proc.port.onmessage!({ data: m })) } };
  e.initialized = true;
  e._nativeCtx = null;
}, 120000);

/** Play `rel` for `seconds` through the worklet with register capture on; the batches, split by chip slot. */
async function capture(rel: string, seconds: number) {
  const { parseFurnaceFile } = await import('@/lib/import/parsers/FurnaceToSong');
  const song = await parseFurnaceFile(readSong(rel), path.basename(rel));
  const res = await engine.startWithCoordinator({ dispatchEnginePosition() {} }, {
    song, synthBus: null, isStillCurrent: () => true, initialSongPos: 0, initialPattPos: 0,
  });
  expect(res.started).toBe(true);
  engine.startRegCapture();
  await new Promise((r) => setTimeout(r, 0));
  const outputs = Array.from({ length: TOTAL_OUTPUTS }, () => [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
  for (let b = 0; b < (seconds * RATE) / BLOCK; b++) proc.process([], outputs, {});
  engine.stopRegCapture();
  await new Promise((r) => setTimeout(r, 0));
  res.cleanup?.();
  const ay = engine.getRegCaptureBatches().filter((b) => b.platformType === FurnaceDispatchPlatform.AY8910);
  const writes = batchesToRegisterWrites(ay);
  const chip = (n: number): RegisterWrite[] => writes.filter((w) => w.port >> 9 === n).map((w) => ({ ...w, port: w.port & 0x1FF }));
  return { writes, chip0: chip(0), chip1: chip(1), native: song.furnaceNative! };
}

const pairs = (w: RegisterWrite[]) => w.flatMap((x) => [x.port, x.data]);

/** S98 dump commands grouped by device byte. */
function s98Streams(b: Uint8Array): Map<number, number[]> {
  const d = new DataView(b.buffer);
  const per = new Map<number, number[]>();
  for (let i = d.getUint32(0x14, true); b[i] !== 0xFD;) {
    if (b[i] === 0xFF) i++; else if (b[i] === 0xFE) i += 5;
    else { const k = per.get(b[i]) ?? []; k.push(b[i + 1], b[i + 2]); per.set(b[i], k); i += 3; }
  }
  return per;
}

/** VGM AY8910 (0xA0) writes split by the second-chip register bit 0x80. */
function vgmStreams(v: Uint8Array): [number[], number[]] {
  const out: [number[], number[]] = [[], []];
  const dv = new DataView(v.buffer);
  let i = 0x34 + dv.getUint32(0x34, true);
  for (; i < v.length && v[i] !== 0x66;) {
    const c = v[i];
    if (c === 0xA0) { out[v[i + 1] >> 7].push(v[i + 1] & 0x7F, v[i + 2]); i += 3; }
    else if (c === 0x61) i += 3;
    else if (c === 0x62 || c === 0x63 || (c >= 0x70 && c <= 0x7F)) i += 1;
    else throw new Error(`unexpected VGM command 0x${c.toString(16)} at ${i}`);
  }
  return out;
}

function taymChunks(t: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(t.buffer);
  const chunks = new Map<string, Uint8Array>();
  for (let o = 16; o < t.length; o += 8 + dv.getUint32(o + 4, true)) {
    chunks.set(String.fromCharCode(...t.slice(o, o + 4)), t.slice(o + 8, o + 8 + dv.getUint32(o + 4, true)));
  }
  return chunks;
}

// Skate or Die's second AY (channels 9-11, after a 6-channel chip and the first AY) is nearly silent for
// its first orders, so it plays longer.
describe.each([
  ['furnace/misc/fragments_turbosound.fur', 20],
  ['furnace/multichip/skate_or_die.fur', 90],
] as const)('TurboSound real capture: %s', { timeout: 240000 }, (rel, seconds) => {
  let cap: Awaited<ReturnType<typeof capture>>;
  beforeAll(async () => { cap = await capture(rel, seconds); }, 240000);

  it('the song has two AY8910 systems and both chips are written during playback', () => {
    expect(cap.native.chipIds.filter((c: number) => c === FurnaceDispatchPlatform.AY8910).length).toBe(2);
    expect(cap.writes.every((w) => w.port >> 9 <= 1)).toBe(true);
    expect(cap.chip0.length).toBeGreaterThan(100);
    expect(cap.chip1.length).toBeGreaterThan(100);
  });

  it('chip 0 and chip 1 carry different register streams', () => {
    expect(pairs(cap.chip1)).not.toEqual(pairs(cap.chip0));
  });

  it('S98 device 0 and device 1 streams equal the captured chip 0 and chip 1 writes', () => {
    const s = s98Streams(exportToS98(cap.writes, { ayClock: 1773400, ayClock2: 1773400 }));
    expect(s.get(0)).toEqual(pairs(cap.chip0));
    expect(s.get(2)).toEqual(pairs(cap.chip1));
  });

  it('VGM first and second AY streams equal the captured chip 0 and chip 1 writes', () => {
    const [a, b] = vgmStreams(exportToVGM(cap.writes, { ayClock: 1773400 }));
    expect(a).toEqual(pairs(cap.chip0));
    expect(b).toEqual(pairs(cap.chip1));
  });

  it('TAYM PSG0 and PSG1 equal each chip exported on its own', () => {
    const c = taymChunks(exportToTAYM(cap.writes, { ayClock: 1773400 }));
    // The shorter stream is padded with frame waits (0xFF / 0xFE n) to the common frame count, then 0xFD.
    for (const [id, own] of [['PSG0', exportToPSG(cap.chip0)], ['PSG1', exportToPSG(cap.chip1)]] as const) {
      const t = c.get(id)!;
      expect(t.slice(0, own.length)).toEqual(own);
      const tail = t.slice(own.length, -1);
      for (let k = 0; k < tail.length; k += tail[k] === 0xFE ? 2 : 1) expect([0xFF, 0xFE]).toContain(tail[k]);
      expect(t[t.length - 1]).toBe(0xFD);
    }
  });
});
