/**
 * Regression 2026-12-24: all 14 Wavetable presets named tables that do not exist ('basic', 'evolve-1', 'bell-32x32'),
 * and the synth plays a plain sine for an unknown name.
 */
import { describe, expect, it } from 'vitest';
import { FACTORY_PRESETS } from '../factoryPresets';
import { WAVETABLE_PRESETS } from '../synthPresets/wavetable';
import { getWavetablePreset } from '../wavetablePresets';

const named: Array<[string, string | undefined]> = [
  ...WAVETABLE_PRESETS.map((p): [string, string | undefined] => [p.name, p.config.wavetableId as string | undefined]),
  ...FACTORY_PRESETS.filter((p) => p.synthType === 'Wavetable').map((p): [string, string | undefined] => [p.name ?? '', p.wavetable?.wavetableId]),
];

describe('Wavetable presets', () => {
  it('every preset names a table that exists and sounds', () => {
    expect(named.length).toBeGreaterThanOrEqual(14);
    const silent = named.filter(([, id]) => !getWavetablePreset(id ?? '')?.frames.every((f) => f.imag.some((v) => v !== 0)));
    expect(silent).toEqual([]);
  });

  it('a saved song with one of the old names keeps its sine', () => {
    for (const id of ['basic', 'evolve-1', 'morph-2', 'bell-32x32', 'brass-32x32', 'choir-32x32', 'm4-bass01']) {
      expect(getWavetablePreset(id), id).toBeUndefined();
    }
  });
});
