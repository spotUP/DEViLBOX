/**
 * SAMPLER-FX-LIMITS part 4 (2026-12-24): does an exported song hold its channel and instrument effects?
 * The song export records ToneEngine's exportTap, which comes after blepInput. Effect slots end in masterEffectsInput or
 * blepInput. Real song, real player worklet, real slot builder and effect: the recording must have the effect on the
 * notes of the slot and leave all other notes as they are.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import type { EffectConfig } from '@typedefs/instrument';
import type { InstrumentEffectGroup, SlotInstruments } from '@engine/tone/ChannelRoutedEffects';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ setChannelStripDubTap() {}, masterEffectsInput: null }) }));
vi.mock('@/hooks/drumpad/useMIDIPadRouting', () => ({ getDrumPadEngine: () => null }));

type Slot = { slotIndex: number; channelMask: number } & SlotInstruments;
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
};
const SR = 48000;
const BLOCKS = 1500;
const OUTPUTS = 5;
const SONG = 'public/data/songs/mod/break the box.mod';
// A 20 Hz low-pass takes the notes of its slot away: what is left of the recording is the rest of the song.
const MUFFLE = { id: 'lp', category: 'tonejs', type: 'Filter', enabled: true, wet: 100,
  parameters: { type: 'lowpass', frequency: 20, rolloff: -48, Q: 0.7, gain: 0 } } as unknown as EffectConfig;

let Ctor: (new (o: unknown) => Proc) | null = null;
async function loadWorklet(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  // The player's glue must see a worklet scope, not a page.
  vi.stubGlobal('window', undefined);
  vi.stubGlobal('document', undefined);
  try {
    await import(/* @vite-ignore */ workletPath);
    for (let i = 0; i < 100 && !g.__libopenmpt; i++) await realDelay(100);
  } finally {
    vi.unstubAllGlobals();
  }
}

function player(slots: Slot[]): Float32Array[] {
  const file = readFileSync(join(process.cwd(), SONG));
  const p = new Ctor!({});
  p.handleMessage_({ data: { cmd: 'play', val: file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) } });
  slots.forEach((val) => p.handleMessage_({ data: { cmd: 'addIsolation', val } }));
  const out = Array.from({ length: OUTPUTS }, () => new Float32Array(BLOCKS * 128));
  for (let b = 0; b < BLOCKS; b++) {
    const o = Array.from({ length: OUTPUTS }, () => [new Float32Array(128), new Float32Array(128)]);
    p.process([], o, {});
    out.forEach((a, i) => a.set(o[i][0], b * 128));
  }
  p.handleMessage_({ data: { cmd: 'stop' } });
  return out;
}

const energy = (a: Float32Array): number => a.reduce((s, v) => s + v * v, 0);
const difference = (a: Float32Array, b: Float32Array): number => energy(a.map((v, i) => v - b[i]));

async function record(channelEffects: Map<number, EffectConfig[]>, instruments: InstrumentEffectGroup[]) {
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(2, BLOCKS * 128, SR);
  Tone.setContext(ctx as never);
  const { ChannelRoutedEffectsManager } = await import('@engine/tone/ChannelRoutedEffects');
  const { registerSidechainResolver } = await import('@engine/tone/MasterEffectsChain');
  const masterEffectsInput = new Tone.Gain(1);
  const blepInput = new Tone.Gain(1);
  masterEffectsInput.connect(blepInput);
  Tone.connect(blepInput as never, ctx.destination as never);
  registerSidechainResolver(() => null, () => masterEffectsInput, () => blepInput);
  const outputs = Array.from({ length: OUTPUTS }, () => ctx.createGain());
  Tone.connect(outputs[0] as never, masterEffectsInput as never);
  const slots = new Map<number, Slot>();
  const worklet = {
    numberOfOutputs: OUTPUTS, port: { postMessage() {} },
    connect(d: AudioNode, o = 0) { outputs[o].connect(d); },
    disconnect(d: AudioNode, o = 0) { outputs[o].disconnect(d); },
  };
  const engine = {
    isAvailable: () => true, maxIsolationSlots: () => OUTPUTS - 1, supportsInstrumentSlots: () => true,
    getWorkletNode: () => worklet, getAudioContext: () => ctx,
    addIsolation(slotIndex: number, channelMask: number, i?: SlotInstruments) { slots.set(slotIndex, { slotIndex, channelMask, ...i }); },
    updateIsolationMask(slotIndex: number, channelMask: number) { const s = slots.get(slotIndex); if (s) s.channelMask = channelMask; },
    removeIsolation(slotIndex: number) { slots.delete(slotIndex); },
  };
  await new ChannelRoutedEffectsManager(masterEffectsInput).rebuild(channelEffects, engine as never, new Map(), undefined, instruments);
  await realDelay(100);
  const played = player([...slots.values()]);
  played.forEach((samples, i) => {
    const buffer = ctx.createBuffer(2, samples.length, SR);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 1);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(outputs[i]);
    source.start();
  });
  const recording = (await ctx.startRendering()).getChannelData(0);
  return { recording, main: played[0], slots: [...slots.values()], wet: played.slice(1) };
}

describe('an exported song keeps its effects', () => {
  beforeAll(async () => {
    await loadWorklet();
    installRealWebAudio();
    await import('@/engine/registry/effects');
  }, 60000);

  it('without effects the recording is the plain song', async () => {
    const [plain] = player([]);
    const { recording } = await record(new Map(), []);
    expect(energy(plain)).toBeGreaterThan(1);
    expect(difference(recording, plain)).toBeLessThan(1e-4 * energy(plain));
  }, 60000);

  it('a channel effect and an instrument effect are both in the recording', async () => {
    const [plain] = player([]);
    const loudest = (make: (n: number) => Slot, count: number) => Array.from({ length: count }, (_, n) => ({ n, e: energy(player([make(n)])[1]) }))
      .sort((a, b) => b.e - a.e)[0];
    const channel = loudest((n) => ({ slotIndex: 0, channelMask: 1 << n }), 4).n;
    const instrument = loudest((n) => ({ slotIndex: 0, channelMask: ~(1 << channel), only: [n + 1] }), 12).n + 1;
    for (const [name, fx, groups] of [
      ['channel', new Map([[channel, [MUFFLE]]]), []],
      ['instrument', new Map(), [{ ids: [instrument], effects: [MUFFLE], effectIds: ['lp'], channelMask: 0b1111 & ~(1 << channel) }]],
    ] as [string, Map<number, EffectConfig[]>, InstrumentEffectGroup[]][]) {
      const r = await record(fx, groups);
      expect(r.slots.length, `${name}: has a slot`).toBe(1);
      const inSlot = energy(r.wet[r.slots[0].slotIndex]);
      expect(inSlot, `${name}: the slot has notes`).toBeGreaterThan(1);
      expect(difference(r.recording, plain), `${name}: the recording is not the dry song`).toBeGreaterThan(0.5 * inSlot);
      expect(difference(r.recording, r.main), `${name}: only the slot is changed`).toBeLessThan(0.05 * inSlot);
    }
  }, 120000);
});
