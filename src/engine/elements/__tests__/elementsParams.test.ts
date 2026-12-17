import { describe, it, expect } from 'vitest';
import { DEFAULT_ELEMENTS, ELEMENTS_CONFIG_KEYS, ELEMENTS_MODEL_NAMES, ELEMENTS_STEPPED_MAX, ElementsParam } from '../ElementsSynth';
import { ELEMENTS_PRESETS } from '../elementsPresets';

describe('Elements parameter table', () => {
  it('has one config key per WASM parameter, in ElementsParam order', () => {
    expect(ELEMENTS_CONFIG_KEYS).toHaveLength(44);
    expect(Object.keys(ElementsParam)).toHaveLength(44);
    expect(Object.keys(DEFAULT_ELEMENTS).sort()).toEqual([...ELEMENTS_CONFIG_KEYS].sort());
    expect(ELEMENTS_CONFIG_KEYS.indexOf('volume')).toBe(ElementsParam.VOLUME);
    expect(ELEMENTS_CONFIG_KEYS.indexOf('model')).toBe(ElementsParam.MODEL);
    expect(ELEMENTS_CONFIG_KEYS.indexOf('spaceAmount')).toBe(ElementsParam.SPACE_AMOUNT);
    expect(ELEMENTS_CONFIG_KEYS.indexOf('spaceSource')).toBe(ElementsParam.SPACE_SOURCE);
    expect(ELEMENTS_CONFIG_KEYS.indexOf('easterEgg')).toBe(ElementsParam.EASTER_EGG);
  });

  it('marks the model, the 12 jack sources and the easter egg as stepped', () => {
    expect(Object.keys(ELEMENTS_STEPPED_MAX)).toHaveLength(14);
    expect(ELEMENTS_STEPPED_MAX.strengthSource).toBe(3);
    // unpatched Strength = full strength on the module; the default patches velocity so notes stay dynamic
    expect(DEFAULT_ELEMENTS.strengthSource).toBe(1);
  });

  it('the String preset sits in the dispersion dead zone (in tune)', () => {
    expect(ELEMENTS_PRESETS[1].config.geometry).toBe(0.25);
  });

  it('ships one preset per resonator model', () => {
    expect(ELEMENTS_PRESETS.map(p => p.config.model)).toEqual(ELEMENTS_MODEL_NAMES.map((_, i) => i));
  });
});
