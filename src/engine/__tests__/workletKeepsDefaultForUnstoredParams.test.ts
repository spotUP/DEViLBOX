import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Owner: "dub-1 plays silent on the keys". A panel stores only the parameters it changed, so the list has holes
// (null once saved). The worklet handed each hole to the engine as 0: every level went to zero.
const root = path.resolve(__dirname, '../../../public');

interface Processor {
  initialized: boolean;
  module: unknown;
  handleMessage(data: Record<string, unknown>): Promise<void> | void;
  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, never>): boolean;
}

/** The processor of a shipped worklet file, made outside a browser */
async function processorOf(file: string): Promise<Processor> {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const names: string[] = [], values: unknown[] = [];
  for (const [, list, from] of source.matchAll(/^import \{([^}]+)\} from '([^']+)';$/gm)) {
    const shared = await import(/* @vite-ignore */ path.resolve(root, path.dirname(file), from)) as Record<string, unknown>;
    for (const name of list.split(',').map(s => s.trim())) { names.push(name); values.push(shared[name]); }
  }
  let made: (new () => Processor) | null = null;
  class Base { port = { postMessage: () => {}, onmessage: null }; }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'currentTime', 'currentFrame', 'sampleRate', ...names,
    source.replace(/^import .*$/gm, '').replace(/^export /gm, ''))(
    Base, (_n: string, c: new () => Processor) => { made = c; }, 0, 0, 48000, ...values);
  return new (made as unknown as new () => Processor)();
}

describe('a parameter the instrument does not store', () => {
  it.each([
    ['chordism/Chordism', '_chordism_set_param'], ['dubplate/Dubplate', '_dubplate_set_param'],
    ['fm1amb/Fm1Amb', '_fm1amb_set_param'], ['fm1dub/Fm1Dub', '_fm1dub_set_param'],
    ['kwasub/KWasub', '_kwasub_set_param'], ['loafbreaker/LoafBreaker', '_loafbreaker_set_param'],
    ['monk/Monk', '_monk_set_param'], ['lemus/Lemus', '_lemus_set_param'],
  ])('is left at the engine default by %s', async (file, setter) => {
    const processor = await processorOf(`${file}.worklet.js`);
    const set: Array<[number, number]> = [];
    processor.initialized = true;
    processor.module = new Proxy({}, {
      get: (_t, name) => name === setter ? (i: number, v: number) => { set.push([i, v]); } : () => 0,
    });
    await processor.handleMessage({ type: 'setParams', values: [undefined, null, 0, 7] });
    expect(set).toEqual([[2, 0], [3, 7]]);
  });

  it('leaves the DUB-1 chord sounding, with the list the owner had', async () => {
    const processor = await processorOf('fm1dub/Fm1Dub.worklet.js');
    await processor.handleMessage({
      type: 'init', sampleRate: 48000,
      wasmBinary: new Uint8Array(fs.readFileSync(path.join(root, 'fm1dub/Fm1Dub.wasm'))),
      jsCode: fs.readFileSync(path.join(root, 'fm1dub/Fm1Dub.js'), 'utf8'),
    });
    expect(processor.initialized).toBe(true);
    await processor.handleMessage({ type: 'setParams', values: [...Array<null>(64).fill(null), 2, 1, 3, 2, 3, 1, 3, 2] });
    await processor.handleMessage({ type: 'noteOn', note: 53, velocity: 100 });
    let peak = 0;
    for (let block = 0; block < 400; block++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      processor.process([], [out], {});
      for (const v of out[0]) peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeGreaterThan(0.01);
  });
});
