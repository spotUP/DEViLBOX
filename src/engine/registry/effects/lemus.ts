/** The effects of the lemus project (AGPL-3.0): the table is lemusEffects.ts, the sound runs in WASM. */
import { EffectRegistry } from '../EffectRegistry';
import type { EffectConfig } from '@typedefs/instrument';
import type { EffectDescriptor } from '../EffectDescriptor';
import { BBE362_PARAMS, BBE362_PRESETS, LEMUS_EFFECTS } from '@engine/lemus/lemusEffects';
import { LEMUS_EFFECT_PRESETS } from '@engine/lemus/lemusEffectPresets';
import { paramNumber } from './paramNumber';

EffectRegistry.register({
  id: 'LemusBbe362', name: 'BBE 362', category: 'wasm', group: 'EQ & Filter',
  loadMode: 'eager',
  description: 'BBE 362 Sonic Maximizer circuit: Lo Contour lifts the lows, Process lifts the highs by level. Original C++ of the lemus project (AGPL-3.0).',
  create: async (c: EffectConfig) => {
    const { LemusEffect } = await import('@engine/lemus/LemusEffect');
    return new LemusEffect('LemusBbe362', {
      ...Object.fromEntries(BBE362_PARAMS.map((p) => [p.key, paramNumber(c.parameters[p.key], p.def)])), wet: c.wet / 100,
    });
  },
  getDefaultParameters: () => Object.fromEntries(BBE362_PARAMS.map((p) => [p.key, p.def])),
  parameters: BBE362_PARAMS.map((p) => ({ key: p.key, label: p.label, type: 'knob' as const, min: p.min, max: p.max, default: p.def })),
  presets: BBE362_PRESETS.map(({ name, values }) => ({ name, params: { ...Object.fromEntries(BBE362_PARAMS.map((p) => [p.key, p.def])), ...values } })),
});

/** A lemus effect whose presets are ours (lemusEffectPresets.ts). */
function registerLemus(id: keyof typeof LEMUS_EFFECT_PRESETS, about: Pick<EffectDescriptor, 'name' | 'group' | 'description' | 'sidechainKeyed'>): void {
  const params = LEMUS_EFFECTS[id].params;
  const defaults = () => Object.fromEntries(params.map((p) => [p.key, p.def]));
  EffectRegistry.register({
    id, ...about, category: 'wasm', loadMode: 'eager',
    create: async (c: EffectConfig) => {
      const { LemusEffect, LemusSideChainEffect } = await import('@engine/lemus/LemusEffect');
      return new (about.sidechainKeyed ? LemusSideChainEffect : LemusEffect)(id, { ...Object.fromEntries(params.map((p) => [p.key, paramNumber(c.parameters[p.key], p.def)])), wet: c.wet / 100 });
    },
    getDefaultParameters: defaults,
    parameters: params.map((p) => ({ key: p.key, label: p.label, type: 'knob' as const, min: p.min, max: p.max, default: p.def })),
    presets: LEMUS_EFFECT_PRESETS[id].map(({ name, params: own }) => ({ name, params: { ...defaults(), ...own } })),
  });
}

registerLemus('LemusRat', {
  name: 'ProCo RAT 1984', group: 'Distortion',
  description: 'ProCo RAT distortion pedal of 1984, its circuit solved part by part: Distortion, a Filter that gets darker to the right, Volume. Original C++ of the lemus project (AGPL-3.0).',
});
registerLemus('LemusA3630', {
  name: 'Alesis 3630', group: 'Dynamics', sidechainKeyed: true,
  description: 'Alesis 3630 dual compressor and limiter with gate: left through channel A, right through B, with its side chain. Original C++ of the lemus project (AGPL-3.0).',
});
