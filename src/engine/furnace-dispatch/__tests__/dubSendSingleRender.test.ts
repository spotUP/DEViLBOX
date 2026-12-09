/**
 * A chip renders exactly once per audio block, dub sends included.
 *
 * Every furnace_dispatch_render call advances the chip's clock. The dub send
 * used to solo its channel and render the chip a second time, so with one
 * dub channel enabled (the default after song load) the song ran at double
 * speed and the main output heard every other block: bruno_time.fur sounded
 * time-stretched and flanged. The send now reads the channel's scope ring.
 *
 * Isolation slots (per-channel effect routing) did the same: they muted every
 * other channel and rendered the chip again per slot. The isolated channels
 * now play on a C++ shadow chip (setIsoMask / renderIso), rendered once.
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
  let isoRenders = 0;
  let needle = 0;
  const isoMasks: [number, number, number][] = [];
  const calls: Record<string, unknown> = {
    render: () => { renders++; needle = (needle + OSC_PER_BLOCK) & 0xffff; },
    setIsoMask: (h: number, slot: number, mask: number) => { isoMasks.push([h, slot, mask]); },
    renderIso: () => { isoRenders++; p.outputBufferL.fill(0.5); p.outputBufferR.fill(0.5); },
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
  return { p, outputs, renders: () => renders, isoRenders: () => isoRenders, isoMasks };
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

  // Not every chip writes silence to a muted channel's scope ring (the fake
  // readOsc here never does), so the worklet gates the send on the mute.
  it('carry nothing for a user-muted channel', async () => {
    const { p, outputs } = amigaSong();
    await p.handleMessage({ type: 'dubChannelEnable', channel: 0 });
    await p.handleMessage({ type: 'mute', chan: 0, mute: true });
    p.process([], outputs, {});
    p.process([], outputs, {});
    expect(Math.max(...outputs[5][0].map(Math.abs))).toBe(0);
    await p.handleMessage({ type: 'mute', chan: 0, mute: false });
    p.process([], outputs, {});
    expect(Math.max(...outputs[5][0].map(Math.abs))).toBeGreaterThan(0);
  });
});

describe('isolation slots on the dispatch worklet', () => {
  it('render each chip once per block with a channel routed to an effect slot', async () => {
    const { p, outputs, renders, isoRenders, isoMasks } = amigaSong();
    await p.handleMessage({ type: 'addIsolation', slotIndex: 0, channelMask: 0b10 });
    for (let b = 0; b < 10; b++) p.process([], outputs, {});
    expect(renders()).toBe(10);
    expect(isoRenders()).toBe(10);
    expect(isoMasks).toEqual([[1, 0, 0b10]]);
    expect(Math.max(...outputs[1][0].map(Math.abs))).toBeGreaterThan(0);
  });

  it('hand the slot back to the chip when the isolation is removed', async () => {
    const { p, outputs, isoMasks } = amigaSong();
    await p.handleMessage({ type: 'addIsolation', slotIndex: 0, channelMask: 0b10 });
    p.process([], outputs, {});
    await p.handleMessage({ type: 'removeIsolation', slotIndex: 0 });
    p.process([], outputs, {});
    expect(isoMasks).toEqual([[1, 0, 0b10], [1, 0, 0]]);
  });
});
