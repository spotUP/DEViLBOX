/**
 * A chip renders exactly once per audio block, dub sends included.
 *
 * Every furnace_dispatch_render call advances the chip's clock. The dub send
 * used to solo its channel and render the chip a second time, so with one
 * dub channel enabled (the default after song load) the song ran at double
 * speed and the main output heard every other block: bruno_time.fur sounded
 * time-stretched and flanged. The send now reads the channel's scope ring.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Chip { key: number; handle: number; numChannels: number; platformType: number }
interface Processor {
  initialized: boolean;
  samplesPerTick: number;
  tickAccumulator: number;
  chips: Map<number, Chip>;
  wasm: unknown;
  outputBufferL: Float32Array;
  outputBufferR: Float32Array;
  updateBufferViews(): void;
  getHeapBuffer(): ArrayBuffer;
  handleMessage(data: Record<string, unknown>): Promise<void>;
  process(inputs: unknown[], outputs: Float32Array[][], parameters: unknown): boolean;
}

let Processor: new () => Processor;

beforeAll(() => {
  const src = readFileSync(resolve(__dirname, '../../../../public/furnace-dispatch/FurnaceDispatch.worklet.js'), 'utf8');
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_name: string, cls: new () => Processor) => { Processor = cls; },
    sampleRate: 48000,
    currentTime: 0,
  };
  new Function(...Object.keys(scope), src)(...Object.values(scope));
});

const AMIGA = 3;
const BLOCK = 128;
const OSC_PER_BLOCK = Math.round(BLOCK * 65536 / 48000);

function amigaSong() {
  const heap = new ArrayBuffer(65536 * 2);
  let renders = 0;
  let needle = 0;
  const calls: Record<string, unknown> = {
    render: () => { renders++; needle = (needle + OSC_PER_BLOCK) & 0xffff; },
    getOscNeedle: () => needle,
    readOsc: (_h: number, _ch: number, _end: number, ptr: number, count: number) => {
      new Int16Array(heap, ptr, count).fill(16384);
    },
  };
  const wasm = new Proxy(calls, { get: (t, k: string) => t[k] ?? (() => 0) });
  const p = new Processor();
  p.initialized = true;
  p.samplesPerTick = 960;   // no sequencer tick inside these blocks
  p.tickAccumulator = 0;
  p.wasm = wasm;
  p.chips = new Map([[AMIGA, { key: AMIGA, handle: 1, numChannels: 4, platformType: AMIGA }]]);
  p.outputBufferL = new Float32Array(BLOCK);
  p.outputBufferR = new Float32Array(BLOCK);
  p.updateBufferViews = () => {};
  p.getHeapBuffer = () => heap;
  const outputs = Array.from({ length: 37 }, () => [new Float32Array(BLOCK), new Float32Array(BLOCK)]);
  return { p, outputs, renders: () => renders };
}

describe('dub sends on the dispatch worklet', () => {
  it('render each chip once per block with a dub channel enabled', async () => {
    const { p, outputs, renders } = amigaSong();
    await p.handleMessage({ type: 'dubChannelEnable', channel: 0 });
    for (let b = 0; b < 10; b++) p.process([], outputs, {});
    expect(renders()).toBe(10);
  });

  it('still carry the channel\'s audio on its send output', async () => {
    const { p, outputs } = amigaSong();
    await p.handleMessage({ type: 'dubChannelEnable', channel: 0 });
    p.process([], outputs, {});
    p.process([], outputs, {});
    expect(Math.max(...outputs[5][0].map(Math.abs))).toBeGreaterThan(0);
  });
});
