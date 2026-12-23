/**
 * The Filter effect's shelf and peaking gain is the dB it is set to (FX3).
 *
 * Tone.Filter converts its decibel `gain` to a linear factor before the
 * biquads, which read decibels: a +6 dB shelf gave +2 dB and a -6 dB cut gave
 * a +0.4 dB boost - the bug the EQ3 bands had (amigaPresetPunch.test.ts).
 * Rendered offline with the real factory and registry nodes on real Tone.
 */
import { describe, it, expect } from 'vitest';
import type * as ToneNS from 'tone';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const SR = 48000;
const SECONDS = 2;
const HZ = 12000; // well above the 2 kHz shelf corner: the full shelf gain

const rmsDb = (x: Float32Array, from = SR / 2): number => {
  let s = 0; for (let i = from; i < x.length; i++) s += x[i] * x[i];
  return 10 * Math.log10(s / (x.length - from) + 1e-20);
};

type Make = (Tone: typeof ToneNS) => Promise<ToneNS.ToneAudioNode>;

async function gainDb(make: Make, after?: (node: ToneNS.ToneAudioNode) => Promise<void>): Promise<number> {
  installRealWebAudio();
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(1, SR * SECONDS, SR);
  Tone.setContext(ctx);
  const input = new Float32Array(SR * SECONDS);
  for (let i = 0; i < input.length; i++) input[i] = 0.1 * Math.sin(2 * Math.PI * HZ * i / SR);
  const buf = ctx.createBuffer(1, input.length, SR);
  buf.copyToChannel(input, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const node = await make(Tone);
  if (after) await after(node);
  Tone.connect(src as never, node as never);
  Tone.connect(node as never, ctx.destination as never);
  src.start();
  const out = (await ctx.startRendering()).getChannelData(0);
  return rmsDb(out) - rmsDb(input);
}

const shelf = (gain: number) => ({ type: 'highshelf', frequency: 2000, rolloff: -12, Q: 1, gain });
const viaFactory = (gain: number): Make => async () => {
  const { createEffect } = await import('@/engine/factories/EffectFactory');
  return await createEffect({ id: 'f', type: 'Filter', category: 'tonejs', enabled: true, wet: 100, parameters: shelf(gain) } as never) as unknown as ToneNS.ToneAudioNode;
};

describe('Filter effect shelf gain is the dB it is set to', () => {
  it('a +6 dB high shelf from the effect factory boosts by 6 dB, not 2 dB', async () => {
    const g = await gainDb(viaFactory(6));
    expect(g).toBeGreaterThan(5.5);
    expect(g).toBeLessThan(6.5);
  }, 60000);

  it('a -6 dB high shelf from the effect registry cuts instead of boosting', async () => {
    const g = await gainDb(async () => {
      const { createFilterEffect } = await import('@/engine/factories/dbGainFilter');
      // The registry's create() goes through the same createFilterEffect.
      const src = (await import('node:fs')).readFileSync('src/engine/registry/effects/tonejs.ts', 'utf8');
      expect(src).toMatch(/return createFilterEffect\(/);
      return createFilterEffect(shelf(-6) as never);
    });
    expect(g).toBeLessThan(-5.5);
    expect(g).toBeGreaterThan(-6.5);
  }, 60000);

  it('a gain knob move to -6 dB cuts by 6 dB (the parameter engine)', async () => {
    const g = await gainDb(viaFactory(0), async (node) => {
      const { applyEffectParametersDiff } = await import('@/engine/tone/EffectParameterEngine');
      applyEffectParametersDiff(node, 'Filter', { gain: -6 });
    });
    expect(g).toBeLessThan(-5.5);
    expect(g).toBeGreaterThan(-6.5);
  }, 60000);
});

/**
 * The effect sounds as the Tone.Filter it replaced, without that filter's four constant sources: they ran in every block of
 * nine filters per 303 song and made each biquad read its settings sample by sample (EFFECT-CHAIN-FAST, 2026-12-23).
 */
describe('Filter effect against Tone.Filter', () => {
  type Params = { type: BiquadFilterType; frequency: number; rolloff: -12 | -24 | -48 | -96; Q: number; gain: number };

  async function render(build: () => Promise<{ node: ToneNS.ToneAudioNode; move?: () => void }>) {
    installRealWebAudio();
    const Tone = await import('tone');
    const ctx = new OfflineAudioContext(1, SR, SR);
    Tone.setContext(ctx);
    let seed = 7;
    const noise = Float32Array.from({ length: SR }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; });
    const buf = ctx.createBuffer(1, SR, SR);
    buf.copyToChannel(noise, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    let sources = 0;
    const create = ctx.createConstantSource.bind(ctx);
    ctx.createConstantSource = () => { sources++; return create(); };
    const { node, move } = await build();
    Tone.connect(src as never, node as never);
    Tone.connect(node as never, ctx.destination as never);
    src.start();
    if (move) void ctx.suspend(0.25).then(() => { move(); return ctx.resume(); });
    return { out: (await ctx.startRendering()).getChannelData(0).slice(), sources };
  }

  async function compare(p: Params, moves?: { frequency: number; Q: number }): Promise<number> {
    const { createFilterEffect, createDbGainFilter } = await import('@/engine/factories/dbGainFilter');
    const old = await render(async () => {
      const node = createDbGainFilter(p);
      return { node, move: moves && (() => { node.frequency.rampTo(moves.frequency, 0.1); node.Q.rampTo(moves.Q, 0.1); }) };
    });
    const now = await render(async () => {
      const node = createFilterEffect(p);
      return { node, move: moves && (() => { node.rampTo('frequency', moves.frequency, 0.1); node.rampTo('Q', moves.Q, 0.1); }) };
    });
    expect(old.sources).toBeGreaterThan(0);
    expect(now.sources).toBe(0);
    let apart = 0;
    let peak = 0;
    now.out.forEach((v, i) => { apart = Math.max(apart, Math.abs(v - old.out[i])); peak = Math.max(peak, Math.abs(old.out[i])); });
    expect(peak).toBeGreaterThan(0.001);
    const db = 20 * Math.log10(apart / peak + 1e-12);
    console.log(`filter ${JSON.stringify(p)} ${JSON.stringify(moves ?? {})}: largest difference ${db.toFixed(1)} dB`);
    return db;
  }

  for (const type of ['highshelf', 'highpass', 'lowpass', 'bandpass', 'peaking', 'lowshelf', 'notch'] as const) {
    it(`${type} is the same sound`, async () => {
      expect(await compare({ type, frequency: 1800, rolloff: -12, Q: 1.3, gain: -4 })).toBeLessThan(-100);
    }, 60000);
  }

  for (const rolloff of [-24, -48, -96] as const) {
    it(`the ${rolloff} dB rolloff is the same sound`, async () => {
      expect(await compare({ type: 'lowpass', frequency: 1800, rolloff, Q: 1, gain: 0 })).toBeLessThan(-100);
    }, 60000);
  }

  it('a knob move sweeps as before', async () => {
    expect(await compare({ type: 'lowpass', frequency: 400, rolloff: -24, Q: 1, gain: 0 }, { frequency: 6000, Q: 4 })).toBeLessThan(-60);
  }, 60000);
});
