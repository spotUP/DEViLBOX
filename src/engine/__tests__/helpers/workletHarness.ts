/**
 * Runs a real AudioWorklet processor file (public/<engine>/<Engine>.worklet.js) under node, with its real WASM, so a test
 * drives the engine through the messages the engine class posts and reads the audio `process()` produces.
 *
 *   const h = await openWorklet({ dir: 'davidwhittaker', name: 'DavidWhittaker', factory: 'createDavidWhittaker' });
 *   await h.send({ type: 'loadModule', moduleData, subsong: 0 });
 *   await h.send({ type: 'play' });
 *   const blocks = h.render(300);        // 300 blocks of 128 frames, [left, right] interleaved per block
 *
 * The worklet scope is faked as far as the processors use it: AudioWorkletProcessor (a port that records what the
 * processor posts back), registerProcessor, sampleRate. Nothing of the processor is replaced.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inlineWorkletImports } from '../workletHarness';

const ROOT = resolve(__dirname, '../../../..');

/** A Buffer's bytes as their own ArrayBuffer: a Buffer may be a view into a larger backing store (Node 24.21 reads do), and `.buffer` alone hands the whole store to WebAssembly. */
function exactArrayBuffer(b: Buffer): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}
export const BLOCK = 128;
export const SAMPLE_RATE = 44100;

/**
 * Runs `f` with no node in sight: an emscripten factory looks for its host the moment it is called, which a swap message
 * may do as well as init (the edited song gets a wasm instance of its own, public/shared/songSwap.js).
 */
export function withoutNode<T>(f: () => T): T {
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try { return f(); } finally { Object.defineProperty(process, 'versions', versions); }
}

interface Processor {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage(m: unknown): void };
  handleMessage?(data: unknown): Promise<void> | void;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

export interface WorkletHarness {
  /** Post a message to the processor, as the engine class's port does, and wait for it to be handled. */
  send(data: Record<string, unknown>): Promise<void>;
  /** Messages the processor posted back, in order. */
  posted: Array<Record<string, unknown>>;
  /** Render `blocks` blocks of 128 frames; each block is the left then the right channel. */
  render(blocks: number): Float32Array[];
  /** The processor itself, for a test that counts what it asks of its wasm. */
  proc: unknown;
}

export async function openWorklet(opts: { dir: string; name: string; factory: string; worklet?: string; transformJs?: (code: string) => string }): Promise<WorkletHarness> {
  const g = globalThis as Record<string, unknown>;
  g.self ??= globalThis;
  (g.self as Record<string, unknown>).location ??= { href: `file:///${opts.dir}/${opts.name}.js` };
  g.WorkerGlobalScope ??= class {};
  g.sampleRate = SAMPLE_RATE;
  // The AudioWorkletGlobalScope clock: the start time of the block being rendered.
  let frames = 0;
  Object.defineProperty(g, 'currentTime', { get: () => frames / SAMPLE_RATE, configurable: true });
  Object.defineProperty(g, 'currentFrame', { get: () => frames, configurable: true });
  const posted: Array<Record<string, unknown>> = [];
  class FakeProcessor {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => { posted.push(m as Record<string, unknown>); } };
  }
  let Registered: (new () => Processor) | null = null;
  const source = inlineWorkletImports(readFileSync(resolve(ROOT, 'public', opts.dir, opts.worklet ?? `${opts.name}.worklet.js`), 'utf8'), opts.dir);
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', source)(
    FakeProcessor, (_n: string, cls: new () => Processor) => { Registered = cls; }, SAMPLE_RATE,
  );
  if (!Registered) throw new Error('the worklet registered no processor');
  const proc = new (Registered as new () => Processor)();
  const send = async (data: Record<string, unknown>): Promise<void> => {
    await withoutNode(() => (proc.handleMessage ? proc.handleMessage(data) : proc.port.onmessage?.({ data })));
    await new Promise((r) => setTimeout(r, 0));
  };
  // An emscripten bundle that also targets node takes `process.versions.node` for its host and reaches for require(); a worklet is a
  // browser scope, so the module is created with no node in sight.
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try {
    await send({
      type: 'init', sampleRate: SAMPLE_RATE,
      // MusicMaker's replayer is the worklet itself: factory '' = no wasm to hand over.
      ...(opts.factory && {
        wasmBinary: exactArrayBuffer(readFileSync(resolve(ROOT, 'public', opts.dir, `${opts.name}.wasm`))),
        // The same glue the engine class hands its worklet (its `transformJS`).
        jsCode: (opts.transformJs ?? ((c: string) => c))(readFileSync(resolve(ROOT, 'public', opts.dir, `${opts.name}.js`), 'utf8')),
      }),
    });
  } finally {
    Object.defineProperty(process, 'versions', versions);
  }
  const render = (blocks: number): Float32Array[] => {
    const out: Float32Array[] = [];
    for (let b = 0; b < blocks; b++) {
      const l = new Float32Array(BLOCK), r = new Float32Array(BLOCK);
      proc.process([], [[l, r]]);
      frames += BLOCK;
      const both = new Float32Array(BLOCK * 2);
      both.set(l); both.set(r, BLOCK);
      out.push(both);
    }
    return out;
  };
  return { send, posted, render, proc };
}

/** True when two rendered runs are sample-for-sample the same. */
export function sameAudio(a: Float32Array[], b: Float32Array[]): boolean {
  return a.length === b.length && a.every((blk, i) => blk.every((v, k) => v === b[i][k]));
}

export function peak(blocks: Float32Array[]): number {
  let m = 0;
  for (const blk of blocks) for (const v of blk) m = Math.max(m, Math.abs(v));
  return m;
}
