/** Pitch and Formant: the table is engine/effects/pitchFormant.ts, the sound comes from the Signalsmith stretcher. */
import { EffectRegistry } from '../EffectRegistry';
import type { EffectConfig } from '@typedefs/instrument';
import { PITCH_FORMANT, pitchFormantDefaults } from '@engine/effects/pitchFormant';
import { paramNumber } from './paramNumber';

EffectRegistry.register({
  id: 'PitchFormant', name: PITCH_FORMANT.name, category: 'wasm', group: PITCH_FORMANT.group, loadMode: 'eager', description: PITCH_FORMANT.description,
  create: async (c: EffectConfig) => {
    const { PitchFormantEffect } = await import('@engine/effects/PitchFormantEffect');
    return new PitchFormantEffect({ ...Object.fromEntries(PITCH_FORMANT.params.map((p) => [p.key, paramNumber(c.parameters[p.key], p.def)])), wet: c.wet / 100 });
  },
  getDefaultParameters: pitchFormantDefaults,
  parameters: PITCH_FORMANT.params.map((p) => ({ key: p.key, label: p.label, type: 'knob' as const, min: p.min, max: p.max, default: p.def })),
  presets: [...PITCH_FORMANT.presets],
});
