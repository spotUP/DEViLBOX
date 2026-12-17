import { describe, it, expect } from 'vitest';
import { DEFAULT_RINGS, RINGS_CONFIG_KEYS, RINGS_MODEL_NAMES, RINGS_STEPPED_MAX, RingsParam, ringsAttenuverterGain } from '../RingsSynth';
import { RINGS_PRESETS } from '../ringsPresets';

describe('Rings parameter table', () => {
  it('has one config key per WASM parameter, in RingsParam order', () => {
    expect(RINGS_CONFIG_KEYS).toHaveLength(24);
    expect(Object.keys(RingsParam)).toHaveLength(24);
    expect(RINGS_CONFIG_KEYS.indexOf('frequencyAmount')).toBe(RingsParam.FREQUENCY_AMOUNT);
    expect(RINGS_CONFIG_KEYS.indexOf('positionSource')).toBe(RingsParam.POSITION_SOURCE);
    expect(RINGS_CONFIG_KEYS.indexOf('evenPatched')).toBe(RingsParam.EVEN_PATCHED);
    expect(Object.keys(DEFAULT_RINGS).sort()).toEqual([...RINGS_CONFIG_KEYS].sort());
    expect(RINGS_CONFIG_KEYS.indexOf('volume')).toBe(RingsParam.VOLUME);
    expect(RINGS_CONFIG_KEYS.indexOf('fx')).toBe(RingsParam.FX);
  });

  it('attenuverters follow cv_scaler.cc: zero at noon, 3.3 at the ends, quartic for Frequency', () => {
    expect(ringsAttenuverterGain(0.5)).toBe(0);
    expect(ringsAttenuverterGain(1)).toBeCloseTo(3.3, 6);
    expect(ringsAttenuverterGain(0)).toBeCloseTo(-3.3, 6);
    expect(ringsAttenuverterGain(0.75)).toBeCloseTo(0.825, 6);
    expect(ringsAttenuverterGain(0.75, true)).toBeCloseTo(0.20625, 6);
  });

  it('every stepped key is a config key and its default is in range', () => {
    for (const [key, max] of Object.entries(RINGS_STEPPED_MAX)) {
      expect(RINGS_CONFIG_KEYS).toContain(key);
      expect(DEFAULT_RINGS[key as keyof typeof DEFAULT_RINGS]).toBeLessThanOrEqual(max);
    }
  });

  it('ships one preset per model, Disastrous Peace included', () => {
    expect(RINGS_MODEL_NAMES).toHaveLength(7);
    expect(RINGS_PRESETS.map(p => p.config.model)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});
