import { describe, it, expect } from 'vitest';
import { EQ_PRESETS, EQ_PRESET_LAYOUTS, eqPresetBands, eqPresetRange } from '../eqPresets';

describe('EQ presets', () => {
  for (const type of Object.keys(EQ_PRESET_LAYOUTS)) {
    for (const preset of EQ_PRESETS) {
      it(`${type} / ${preset.label} writes every band inside its range`, () => {
        const bands = eqPresetBands(type, preset.id);
        expect(bands.map((b) => b.param)).toEqual(EQ_PRESET_LAYOUTS[type].map((s) => s.param));
        for (const b of bands) {
          const r = eqPresetRange(type, b.param)!;
          expect(b.value).toBeGreaterThanOrEqual(r.min);
          expect(b.value).toBeLessThanOrEqual(r.max);
        }
      });
    }
  }

  it('Flat is all zero gains and Bass Boost lifts the lows more than the highs', () => {
    expect(eqPresetBands('GEQ31', 'flat').every((b) => b.value === 0)).toBe(true);
    const g = eqPresetBands('GEQ31', 'bass-boost');
    expect(g[7].value).toBeGreaterThan(3);
    expect(g[27].value).toBeLessThan(0.5);
  });
});
