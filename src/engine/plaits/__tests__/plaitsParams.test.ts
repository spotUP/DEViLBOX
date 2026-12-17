import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PLAITS, PLAITS_CONFIG_KEYS, PLAITS_ENGINE_CONTROLS, PLAITS_ENGINE_NAMES, PlaitsParam,
} from '../PlaitsSynth';
import { PLAITS_PRESETS } from '../plaitsPresets';

describe('Plaits parameter table', () => {
  it('has one config key per WASM parameter, in PlaitsParam order', () => {
    expect(PLAITS_CONFIG_KEYS).toHaveLength(15);
    expect(Object.keys(DEFAULT_PLAITS).sort()).toEqual([...PLAITS_CONFIG_KEYS].sort());
    expect(PLAITS_CONFIG_KEYS.indexOf('release')).toBe(Object.values(PlaitsParam).length - 1);
  });

  it('names all 24 engines with their three control labels, and ships a preset per engine', () => {
    expect(PLAITS_ENGINE_NAMES).toHaveLength(24);
    expect(PLAITS_ENGINE_CONTROLS).toHaveLength(24);
    expect(PLAITS_PRESETS).toHaveLength(24);
    expect(new Set(PLAITS_PRESETS.map(p => p.config.engine)).size).toBe(24);
  });
});
