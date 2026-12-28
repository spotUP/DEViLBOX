// @vitest-environment node
/**
 * Owner 2026-12-27: with a MOD the mixer faders moved nothing, "Samples follow mute and solo". The fader of a
 * channel now scales its samples inside libopenmpt, on top of the song's own volumes. Real worklet, real libopenmpt.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
};
type Message = { cmd: string; val?: unknown };

let Ctor: (new (o: unknown) => Proc) | null = null;
const loadWorklet = async (): Promise<new (o: unknown) => Proc> => {
  if (Ctor) return Ctor;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  return Ctor!;
};

const file = readFileSync(join(process.cwd(), 'src/__tests__/fixtures/micro15-goto80.mod'));
const song = (): ArrayBuffer => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const fader = (channel: number, gain: number): Message => ({ cmd: 'setChannelGain', val: { channel, gain } });

/** Main mix and slot 0, left channel, after these messages. */
async function render(messages: Message[], blocks = 800): Promise<[Float32Array, Float32Array]> {
  const p = new (await loadWorklet())({});
  p.handleMessage_({ data: { cmd: 'play', val: song() } });
  for (const data of messages) p.handleMessage_({ data });
  const out: [Float32Array, Float32Array] = [new Float32Array(blocks * 128), new Float32Array(blocks * 128)];
  for (let b = 0; b < blocks; b++) {
    const o = Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
    p.process([], o, {});
    out.forEach((a, i) => a.set(o[i][0], b * 128));
  }
  p.handleMessage_({ data: { cmd: 'stop' } });
  return out;
}
const worst = (a: Float32Array, f: (i: number) => number): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - f(i))), 0);
const all = (gain: number): Message[] => [0, 1, 2, 3].map((ch) => fader(ch, gain));

describe('mixer fader on a MOD', () => {
  it('at 1 leaves every sample of the mix as it was, bit for bit', async () => {
    const [ref] = await render([]);
    const [set] = await render(all(1));
    expect(worst(ref, () => 0)).toBeGreaterThan(0.01);
    expect(worst(set, (i) => ref[i])).toBe(0);
  }, 60000);

  it('at a half gives half the sound, at 0 none', async () => {
    const [ref] = await render([]);
    const [half] = await render(all(0.5));
    const [none] = await render(all(0));
    expect(worst(half, (i) => ref[i] / 2)).toBeLessThan(1e-3);
    expect(worst(none, () => 0)).toBeLessThan(1e-6);
  }, 60000);

  it('takes one channel down, in its isolation slot too, and leaves the others', async () => {
    const slot: Message = { cmd: 'addIsolation', val: { slotIndex: 0, channelMask: 1 } };
    const [ref, refSlot] = await render([slot]);
    for (const order of [[fader(0, 0.5), slot], [slot, fader(0, 0.5)]]) {
      const [main, one] = await render(order);
      expect(worst(refSlot, () => 0)).toBeGreaterThan(0.01);
      expect(worst(one, (i) => refSlot[i] / 2)).toBeLessThan(1e-3);
      expect(worst(main, (i) => ref[i])).toBeLessThan(1e-3);
    }
  }, 60000);

  it('stays down when the module is edited while it plays', async () => {
    const [none] = await render([...all(0), { cmd: 'hotReload', val: song() }]);
    expect(worst(none, () => 0)).toBeLessThan(1e-6);
  }, 60000);
});
