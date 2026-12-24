/**
 * Headless FurnaceDispatch register capture: the real worklet file running the real WASM, driven by the
 * real FurnaceDispatchEngine. The caller's test file must vi.mock '@/engine/ToneEngine',
 * '@/stores/useNotificationStore' and '@utils/audio-context' (see turboSoundRealCapture.test.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { expect } from 'vitest';
import { installFurnaceFileOpsWasm, readSong, repoRoot } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { DispatchRegBatch } from '../dispatchRegCapture';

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

/** Boot the worklet + engine once (beforeAll, 120 s). */
export async function setupDispatchCapture(): Promise<void> {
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
}

/** Play `rel` for `seconds` through the worklet with register capture on; every captured batch. `edit` changes the parsed song first. */
export async function captureBatches(rel: string, seconds: number, edit?: (song: TrackerSong) => void) {
  const { parseFurnaceFile } = await import('@/lib/import/parsers/FurnaceToSong');
  const song = await parseFurnaceFile(readSong(rel), path.basename(rel));
  edit?.(song);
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
  return { batches: engine.getRegCaptureBatches(), native: song.furnaceNative! };
}
