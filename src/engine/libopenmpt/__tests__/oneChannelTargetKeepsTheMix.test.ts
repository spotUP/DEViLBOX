// @vitest-environment node
/**
 * Owner 2026-12-10: playing a MOD under libopenmpt, Master Effects > 31-Band Graphic EQ, ONE click on
 * a channel button killed all audio. One click from ALL aims the effect at every channel but the
 * clicked one (toggleChannelTarget), so the engine posts addIsolation(slot 0, all-but-one) and then
 * updateMainMask(~isolated). The invariant: main output + slot output together carry every channel,
 * i.e. their sum equals the unisolated mix.
 *
 * Real worklet + real libopenmpt wasm, the engine's exact message sequence.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toggleChannelTarget } from '@/lib/masterFx/quantizedChannelRouting';

type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  modulePtr: number;
  channels: number;
};

const SR = 48000;

let Ctor: (new (o: unknown) => Proc) | null = null;
const loadWorklet = async (): Promise<new (o: unknown) => Proc> => {
  if (Ctor) return Ctor;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  return Ctor!;
};

const outputs = (): Float32Array[][] => Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
const rms = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

describe('one channel button click from ALL keeps the whole song audible', () => {
  it.each([
    'micro15-goto80.mod',
    'ultraux-vision.mod',
  ])('%s: main + isolation slot sum to the unisolated mix', async (file) => {
    const Ctor = await loadWorklet();
    const bytes = readFileSync(join(process.cwd(), 'src/__tests__/fixtures', file));
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const ref = new Ctor({});
    ref.handleMessage_({ data: { cmd: 'play', val: buffer.slice(0) } });
    const p = new Ctor({});
    p.handleMessage_({ data: { cmd: 'play', val: buffer } });
    const n = p.channels;

    // The click: from ALL (undefined), channel 0 toggled.
    const selected = toggleChannelTarget(undefined, 0, n);
    expect(selected, 'one click from ALL selects every channel but the clicked one').toEqual(
      Array.from({ length: n - 1 }, (_, i) => i + 1));
    const channelMask = selected!.reduce((m, c) => m | (1 << c), 0);
    // LibopenmptEngine.addIsolation then _updateMainMuteMask, verbatim.
    p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 0, channelMask } } });
    p.handleMessage_({ data: { cmd: 'updateMainMask', val: 0xFFFFFFFF & ~channelMask } });

    let mainE = 0, slotE = 0, refE = 0, worst = 0;
    for (let b = 0; b < 400; b++) {
      const o = outputs();
      const r = outputs();
      p.process([], o, {});
      ref.process([], r, {});
      mainE += rms(o[0][0]); slotE += rms(o[1][0]); refE += rms(r[0][0]);
      for (let i = 0; i < 128; i++) worst = Math.max(worst, Math.abs(o[0][0][i] + o[1][0][i] - r[0][0][i]));
    }
    expect(refE, 'the reference mix is not silent').toBeGreaterThan(0.1);
    expect(slotE, 'the isolation slot renders its channels').toBeGreaterThan(0.05 * refE);
    expect(worst, 'main + slot = unisolated mix').toBeLessThan(1e-3);
    // eslint-disable-next-line no-console
    console.log(`[probe] ${file} ch=${n} main=${mainE.toFixed(3)} slot=${slotE.toFixed(3)} ref=${refE.toFixed(3)} worst=${worst.toExponential(2)}`);

    p.handleMessage_({ data: { cmd: 'stop' } });
    ref.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);
});
