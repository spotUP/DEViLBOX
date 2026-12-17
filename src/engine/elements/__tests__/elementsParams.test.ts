import { describe, it, expect } from 'vitest';
import { DEFAULT_ELEMENTS, ELEMENTS_CONFIG_KEYS, ELEMENTS_MODEL_NAMES, ElementsParam } from '../ElementsSynth';
import { ELEMENTS_PRESETS } from '../elementsPresets';

describe('Elements parameter table', () => {
  it('has one config key per WASM parameter, in ElementsParam order', () => {
    expect(ELEMENTS_CONFIG_KEYS).toHaveLength(18);
    expect(Object.keys(DEFAULT_ELEMENTS).sort()).toEqual([...ELEMENTS_CONFIG_KEYS].sort());
    expect(ELEMENTS_CONFIG_KEYS.indexOf('volume')).toBe(ElementsParam.VOLUME);
    expect(ELEMENTS_CONFIG_KEYS.indexOf('model')).toBe(ElementsParam.MODEL);
  });

  it('ships one preset per resonator model', () => {
    expect(ELEMENTS_PRESETS.map(p => p.config.model)).toEqual(ELEMENTS_MODEL_NAMES.map((_, i) => i));
  });
});
