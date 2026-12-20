/**
 * MASTER-FX-TOGGLE-ALWAYS-ON (owner, 2026-12-20): the switch next to the
 * Master FX button read on with an empty chain, so it looked like effects ran.
 * Owner pick: off while the chain is empty, on once an effect is added.
 */
import { describe, it, expect } from 'vitest';
import { selectMasterFxSwitchOn } from '../useAudioStore';
import type { EffectConfig } from '@typedefs/instrument';

const fx = { id: 'a', type: 'Distortion', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;

describe('Master FX quick switch', () => {
  it('is off with an empty chain, on with an effect, off when bypassed', () => {
    expect(selectMasterFxSwitchOn({ masterEffects: [], masterEffectsBypassed: false })).toBe(false);
    expect(selectMasterFxSwitchOn({ masterEffects: [fx], masterEffectsBypassed: false })).toBe(true);
    expect(selectMasterFxSwitchOn({ masterEffects: [fx], masterEffectsBypassed: true })).toBe(false);
  });
});
