// @vitest-environment node
/**
 * Owner 2026-12-10 (MASTERFX-RETARGET-DROPOUT): with a 31-Band Graphic EQ aimed at channels, every
 * channel button click dropped the audio for a moment, "No Drums" for a long time. The worklet used
 * to mask the slot's channels out of the main replayer: the two replayers never agreed at once (a
 * channel volume lands on the next tick, a slot made mid-song lacks the notes struck earlier), and
 * the two port messages of a retarget had a render quantum between them. The invariant: in every
 * quantum, main output + slot output carry every channel, i.e. their sum equals the unisolated mix.
 * The worklet now keeps it by construction: main renders everything and subtracts the slots.
 *
 * Real worklet + real libopenmpt wasm, the engine's exact message sequences, one quantum rendered
 * after each message.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toggleChannelTarget } from '@/lib/masterFx/quantizedChannelRouting';

type Msg = { cmd: string; val?: unknown };
type Proc = {
  handleMessage_: (m: { data: Msg }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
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
const maskOf = (chs: number[]): number => chs.reduce((m, c) => m | (1 << c), 0);
const mainMask = (isolated: number): number => 0xFFFFFFFF & ~isolated;

describe('a channel retarget keeps every channel audible in every render quantum', () => {
  it.each([
    'micro15-goto80.mod',
    'ultraux-vision.mod',
  ])('%s: main + slot = unisolated mix across add, retarget and remove', async (file) => {
    const Ctor = await loadWorklet();
    const bytes = readFileSync(join(process.cwd(), 'src/__tests__/fixtures', file));
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

    const ref = new Ctor({});
    ref.handleMessage_({ data: { cmd: 'play', val: buffer.slice(0) } });
    const p = new Ctor({});
    p.handleMessage_({ data: { cmd: 'play', val: buffer } });
    const n = p.channels;

    let worst = 0, refE = 0, slotE = 0, quanta = 0;
    const render = (): void => {
      const o = outputs();
      const r = outputs();
      p.process([], o, {});
      ref.process([], r, {});
      quanta++;
      for (let i = 0; i < 128; i++) {
        refE += Math.abs(r[0][0][i]);
        slotE += Math.abs(o[1][0][i]);
        worst = Math.max(worst, Math.abs(o[0][0][i] + o[1][0][i] - r[0][0][i]));
      }
    };
    // Each message is followed by a quantum: the worst case of the port's timing.
    const send = (...msgs: Msg[]): void => { for (const m of msgs) { p.handleMessage_({ data: m }); render(); } };

    // The slot exists from the first quantum (a mid-song slot is seeked by order/row and does not
    // carry notes struck on earlier rows, so it is created once and retargeted in place).
    const a = maskOf(toggleChannelTarget(undefined, 0, n)!); // from ALL: channel 0 only
    send({ cmd: 'addIsolation', val: { slotIndex: 0, channelMask: a } }, { cmd: 'updateMainMask', val: mainMask(a) });
    for (let b = 0; b < 50; b++) render();
    // Click channel 1 too: the slot is retargeted in place (updateIsolationMask, updateMainMask).
    const bMask = maskOf(toggleChannelTarget(toggleChannelTarget(undefined, 0, n), 1, n)!);
    send({ cmd: 'updateIsolationMask', val: { slotIndex: 0, channelMask: bMask } }, { cmd: 'updateMainMask', val: mainMask(bMask) });
    for (let b = 0; b < 50; b++) render();
    // And back.
    send({ cmd: 'updateIsolationMask', val: { slotIndex: 0, channelMask: a } }, { cmd: 'updateMainMask', val: mainMask(a) });
    for (let b = 0; b < 50; b++) render();
    // Back to ALL (removeIsolation, updateMainMask).
    send({ cmd: 'removeIsolation', val: { slotIndex: 0 } }, { cmd: 'updateMainMask', val: mainMask(0) });
    for (let b = 0; b < 50; b++) render();

    // A first click mid-song: the new slot is seeked to the position and has none of the notes
    // struck earlier. They stay in the main output until the slot carries them ("No Drums" dropped
    // the audio for a long time).
    send({ cmd: 'addIsolation', val: { slotIndex: 0, channelMask: bMask } }, { cmd: 'updateMainMask', val: mainMask(bMask) });
    for (let b = 0; b < 200; b++) render();

    // A user mute of a slot channel and of a main channel silences each in both replayers alike.
    const muted = { cmd: 'setMuteMask', val: 0xFFFFFFFF & ~0b101 };
    ref.handleMessage_({ data: muted });
    send(muted);
    for (let b = 0; b < 50; b++) render();

    expect(slotE / quanta, 'the slot carries its channels').toBeGreaterThan(0.1);
    expect(refE / quanta, 'the reference mix is not silent').toBeGreaterThan(1);
    expect(worst, 'main + slot = unisolated mix in every quantum').toBeLessThan(1e-3);

    p.handleMessage_({ data: { cmd: 'stop' } });
    ref.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);
});
