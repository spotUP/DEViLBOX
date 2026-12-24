/**
 * A worklet file is evaluated once per audio context, so all its nodes share its module variables. Tunefish, WaveSabre and
 * Oidos kept their engine there: a second instrument, or a second tracker channel, replaced the first one's engine, and a key
 * on the first sounded on both. Two nodes of one file, as the app makes them (src/engine/perChannelNativeSynths.ts).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, inlineWorkletImports, stereoOutputs, type WorkletMsg, type WorkletProc } from './workletHarness';
import { emscriptenTransform } from '@/components/instruments/curves/__tests__/wasmRig';

const bytes = (file: string) => new Uint8Array(readFileSync(resolve(ROOT, file)));
const emscripten = (stem: string) => ({ wasmBinary: bytes(stem + '.wasm'), jsCode: emscriptenTransform(readFileSync(resolve(ROOT, stem + '.js'), 'utf8')) });

const ENGINES: [string, string, () => object][] = [
  ['Tunefish', 'public/tunefish/Tunefish.worklet.js', () => ({ wasmBytes: emscripten('public/tunefish/TunefishSynth') })],
  ['WaveSabre', 'public/wavesabre/WaveSabre.worklet.js', () => ({ wasmBytes: emscripten('public/wavesabre/WaveSabreSynth'), synthType: 'falcon' })],
  ['Oidos', 'public/oidos/Oidos.worklet.js', () => ({ wasmBytes: bytes('public/oidos/Oidos.wasm') })],
];

/** Two nodes of one worklet file, the second made after the first is ready. */
async function twoNodes(file: string, init: () => object) {
  let Processor!: new () => WorkletProc;
  let port!: { posted: WorkletMsg[]; postMessage: (m: WorkletMsg) => void; onmessage: ((e: { data: unknown }) => void) | null };
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class {
      port: typeof port;
      constructor() {
        const posted: WorkletMsg[] = [];
        port = { posted, postMessage: (m) => posted.push(m), onmessage: null };
        this.port = port;
      }
    },
    registerProcessor: (_n: string, cls: new () => WorkletProc) => { Processor = cls; },
    sampleRate: 48000, currentTime: 0,
  };
  new Function(...Object.keys(scope), inlineWorkletImports(readFileSync(resolve(ROOT, file), 'utf8'), file.split('/')[1]))(...Object.values(scope));
  const node = async () => {
    const proc = new Processor();
    const own = port;
    const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
    Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // an emscripten loader looks for its host
    try {
      own.onmessage!({ data: { type: 'init', data: init() } });
      for (let i = 0; i < 400 && !own.posted.some((p) => p.type === 'ready'); i++) await new Promise((r) => setTimeout(r, 10));
    } finally { Object.defineProperty(process, 'versions', versions); }
    if (!own.posted.some((p) => p.type === 'ready')) throw new Error(`${file}: not ready ${JSON.stringify(own.posted)}`);
    return { proc, send: (type: string, data: object) => own.onmessage!({ data: { type, data } }) };
  };
  return [await node(), await node()] as const;
}

describe('two nodes of one worklet each play their own engine', () => {
  it.each(ENGINES.flatMap(([name, file, init]) => [0, 1].map((keyed) => [name, keyed === 0 ? 'first' : 'second', file, init, keyed] as const)))(
    '%s: a key on the %s node sounds there and not on the other', async (name, which, file, init, keyed) => {
      const nodes = await twoNodes(file, init);
      nodes[keyed].send('noteOn', { note: 60, velocity: 127 });
      const peaks = [0, 0];
      for (let block = 0; block < 200; block++) {
        nodes.forEach(({ proc }, i) => {
          const out = stereoOutputs(1);
          proc.process([], out);
          for (const v of out[0][0]) peaks[i] = Math.max(peaks[i], Math.abs(v));
        });
      }
      console.log(`[MEASURED] ${name}, key on the ${which} node: peaks ${peaks.map((p) => p.toFixed(3)).join(' and ')}`);
      expect(peaks[keyed]).toBeGreaterThan(0.001);
      expect(peaks[1 - keyed]).toBeLessThan(peaks[keyed] / 1000);
    });
});
