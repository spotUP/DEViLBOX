import { describe, it, expect } from 'vitest';
import { DEFAULT_RINGS, RINGS_CONFIG_KEYS, RINGS_MODEL_NAMES, RingsParam } from '../RingsSynth';
import { RINGS_PRESETS } from '../ringsPresets';

describe('Rings parameter table', () => {
  it('has one config key per WASM parameter, in RingsParam order', () => {
    expect(RINGS_CONFIG_KEYS).toHaveLength(9);
    expect(Object.keys(DEFAULT_RINGS).sort()).toEqual([...RINGS_CONFIG_KEYS].sort());
    expect(RINGS_CONFIG_KEYS.indexOf('volume')).toBe(RingsParam.VOLUME);
    expect(RINGS_CONFIG_KEYS.indexOf('fx')).toBe(RingsParam.FX);
  });

  it('ships one preset per model, Disastrous Peace included', () => {
    expect(RINGS_MODEL_NAMES).toHaveLength(7);
    expect(RINGS_PRESETS.map(p => p.config.model)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});
