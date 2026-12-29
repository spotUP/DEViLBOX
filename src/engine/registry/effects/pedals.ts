/** The pedals that were plugins on another server; the table is engine/effects/pedals.ts, the sound runs in WASM. */
import { EffectRegistry } from '../EffectRegistry';
import type { EffectConfig } from '@typedefs/instrument';
import { PEDALS, PEDAL_TYPES, pedalDefaults, type Pedal } from '@engine/effects/pedals';
import { paramNumber } from './paramNumber';

EffectRegistry.register(PEDAL_TYPES.map((id) => {
  const pedal: Pedal = PEDALS[id];
  return {
    id, name: pedal.name, category: 'wasm' as const, group: pedal.group, loadMode: 'eager' as const, description: pedal.description,
    create: async (c: EffectConfig) => {
      const { PedalEffect } = await import('@engine/effects/PedalEffect');
      return new PedalEffect(id, { ...Object.fromEntries(pedal.params.map((p) => [p.key, paramNumber(c.parameters[p.key], p.def)])), wet: c.wet / 100 });
    },
    getDefaultParameters: () => pedalDefaults(id),
    parameters: pedal.params.map((p) => ({ key: p.key, label: p.label, type: 'knob' as const, min: p.min, max: p.max, default: p.def })),
    presets: [...pedal.presets],
  };
}));
