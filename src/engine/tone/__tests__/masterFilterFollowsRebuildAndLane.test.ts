/**
 * The master Filter lost its new values when the chain was rebuilt with only parameters changed, and an automation
 * lane on it stepped once per row (2026-12-24). Rendered offline with the real nodes.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import type * as ToneNS from 'tone';
import type { EffectConfig } from '@typedefs/instrument';
import type { MasterEffectsContext } from '../MasterEffectsChain';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

// Tone picks its context classes when it loads, so the real ones must be there before any engine import.
beforeAll(() => { installRealWebAudio(); });

const SR = 48000;
const HZ = 6000;
type Parameters = Record<string, number | string>;
const fx = (type: string, parameters: Parameters): EffectConfig =>
  ({ id: 'fx', category: 'tonejs', type, enabled: true, wet: 100, parameters }) as unknown as EffectConfig;

async function contextFor(node: unknown, config: EffectConfig): Promise<MasterEffectsContext> {
  const { applyEffectParametersDiff } = await import('../EffectParameterEngine');
  return {
    masterEffectConfigs: new Map([[config.id, { node, config }]]),
    applyEffectParametersDiff, updateBpmSyncedEffects: async () => {},
  } as unknown as MasterEffectsContext;
}

/** One second of a sine through the effect; `move` acts on the chain before the render. Returns the gain in dB around a time. */
async function render(config: EffectConfig, move: (ctx: MasterEffectsContext) => Promise<void>): Promise<(at: number) => number> {
  const Tone = await import('tone');
  const audio = new OfflineAudioContext(1, SR, SR);
  Tone.setContext(audio);
  const input = Float32Array.from({ length: SR }, (_, i) => 0.1 * Math.sin(2 * Math.PI * HZ * i / SR));
  const buf = audio.createBuffer(1, SR, SR);
  buf.copyToChannel(input, 0);
  const src = audio.createBufferSource();
  src.buffer = buf;
  const { createEffect } = await import('@/engine/factories/EffectFactory');
  const node = await createEffect(config) as unknown as ToneNS.ToneAudioNode;
  await move(await contextFor(node, config));
  Tone.connect(src as never, node as never);
  Tone.connect(node as never, audio.destination as never);
  src.start();
  const out = (await audio.startRendering()).getChannelData(0).slice();
  const energy = (x: Float32Array, at: number) => {
    let sum = 0;
    for (let i = Math.round((at - 0.005) * SR); i < Math.round((at + 0.005) * SR); i++) sum += x[i] * x[i];
    return sum;
  };
  return (at) => 10 * Math.log10(energy(out, at) / energy(input, at) + 1e-12);
}

const lowPass = { type: 'lowpass', frequency: 20000, rolloff: -12, Q: 1, gain: 0 };
const shelf = { type: 'highshelf', frequency: 300, rolloff: -12, Q: 1, gain: 0 };
const eq3 = { low: 0, mid: 0, high: 0, lowFrequency: 250, highFrequency: HZ };

describe('a rebuild that only changes parameters', () => {
  it.each([
    ['Filter', lowPass, { ...lowPass, frequency: 600 }, -30],
    ['EQ3', eq3, { ...eq3, high: -12 }, -10],
  ])('%s takes the new values', async (type, before, after, below) => {
    const { updateEffectParameters } = await import('../MasterEffectsChain');
    const gain = await render(fx(type, before), async (ctx) => {
      updateEffectParameters(ctx, [fx(type, after)]);
      expect(ctx.masterEffectConfigs.get('fx')!.config.parameters).toEqual(after);
    });
    expect(gain(0.8)).toBeLessThan(below);
  }, 60000);

  it('unchanged values leave the sound alone', async () => {
    const { updateEffectParameters } = await import('../MasterEffectsChain');
    const still = await render(fx('Filter', shelf), async () => {});
    const rebuilt = await render(fx('Filter', shelf), async (ctx) => updateEffectParameters(ctx, [fx('Filter', { ...shelf })]));
    for (const at of [0.01, 0.5, 0.9]) expect(rebuilt(at)).toBe(still(at));
  }, 60000);
});

describe('an effect the parameter engine has no case for', () => {
  it('takes a knob move by parameter name', async () => {
    const { updateMasterEffectParams } = await import('../MasterEffectsChain');
    const node = { setParam: vi.fn() };
    updateMasterEffectParams(await contextFor(node, fx('ElakSVF', { '0': 512, '1': 512 })), 'fx', fx('ElakSVF', { '0': 300, '1': 512 }));
    expect(node.setParam.mock.calls).toEqual([['0', 300]]);
  });
});

describe('an automation lane on the master Filter', () => {
  it.each([-12, -24])('glides through rows scheduled ahead, rolloff %s', async (rolloff) => {
    const { rampMasterEffectParam } = await import('../MasterEffectsChain');
    const stages = rolloff / -12;
    const gain = await render(fx('Filter', { ...shelf, rolloff }), async (ctx) => {
      for (let row = 0; row < 4; row++) {
        expect(rampMasterEffectParam(ctx, 'fx', 'gain', -3 * row, -3 * (row + 1), row * 0.25, 0.25, false)).toBe(-3 * (row + 1));
      }
      expect(ctx.masterEffectConfigs.get('fx')!.config.parameters.gain).toBe(-12);
    });
    // A straight line of -12 dB per second in every stage, inside the rows as well as at their edges.
    for (const at of [0.125, 0.24, 0.375, 0.49, 0.625, 0.74, 0.875]) {
      expect(Math.abs(gain(at) - -12 * at * stages), `at ${at} s`).toBeLessThan(0.5);
    }
  }, 60000);
});
