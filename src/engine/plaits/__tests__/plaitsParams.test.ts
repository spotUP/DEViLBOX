import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PLAITS, PLAITS_CONFIG_KEYS, PLAITS_ENGINE_CONTROLS, PLAITS_ENGINE_NAMES, PLAITS_OCTAVE_NAMES, PLAITS_SOURCE_KEYS,
  PLAITS_STEPPED_MAX, PlaitsParam, plaitsFrequencySemitones,
} from '../PlaitsSynth';
import { PLAITS_PRESETS } from '../plaitsPresets';

describe('Plaits parameter table', () => {
  it('has one config key per WASM parameter, in PlaitsParam order', () => {
    expect(PLAITS_CONFIG_KEYS).toHaveLength(23);
    expect(Object.keys(DEFAULT_PLAITS).sort()).toEqual([...PLAITS_CONFIG_KEYS].sort());
    expect(PLAITS_CONFIG_KEYS.indexOf('release')).toBe(PlaitsParam.RELEASE);
    expect(PLAITS_CONFIG_KEYS.indexOf('octave')).toBe(PlaitsParam.OCTAVE);
    expect(PLAITS_CONFIG_KEYS.indexOf('modulationDepth')).toBe(Object.values(PlaitsParam).length - 1);
  });

  it('maps the Frequency knob like the module (ui.cc): full range, one octave per LED, low frequency range', () => {
    expect(plaitsFrequencySemitones(0.5, 9)).toBe(0);
    expect(plaitsFrequencySemitones(1, 9)).toBe(48);
    expect(plaitsFrequencySemitones(0.5, 5)).toBe(0);
    expect(plaitsFrequencySemitones(1, 4)).toBe(-5);
    expect(plaitsFrequencySemitones(0.5, 0)).toBeCloseTo(-108.37);
    expect(PLAITS_OCTAVE_NAMES).toHaveLength(PLAITS_STEPPED_MAX.octave! + 1);
  });

  it('keeps every jack source unpatched by default, so old patches sound the same', () => {
    for (const key of PLAITS_SOURCE_KEYS) expect(DEFAULT_PLAITS[key]).toBe(0);
  });

  it('names all 24 engines with their three control labels, and ships a preset per engine', () => {
    expect(PLAITS_ENGINE_NAMES).toHaveLength(24);
    expect(PLAITS_ENGINE_CONTROLS).toHaveLength(24);
    expect(PLAITS_PRESETS).toHaveLength(24);
    expect(new Set(PLAITS_PRESETS.map(p => p.config.engine)).size).toBe(24);
  });
});
