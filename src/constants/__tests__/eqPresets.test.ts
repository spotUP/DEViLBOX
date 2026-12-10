import { describe, it, expect } from 'vitest';
import { FX_PRESETS } from '../fxPresets';
import { EQ_PRESETS, EQ_PRESET_LAYOUTS, eqPresetBands, eqPresetRange } from '../eqPresets';

/** Used only as the 8-bit head in front of club presets (withAmigaHead), not offered as its own preset. */
const HEAD_ONLY = 'amiga-sub-air';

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

  it('the Amiga curves reach the 31-band EQ exactly as written, and every other EQ by interpolation', () => {
    const amiga = EQ_PRESETS.filter((p) => p.id.startsWith('amiga-'));
    expect(amiga).toHaveLength(9);
    for (const p of amiga) {
      expect(p.curve, p.id).toHaveLength(31);
      expect(eqPresetBands('GEQ31', p.id).map((b) => b.value), p.id).toEqual(p.curve);
      if (p.id === HEAD_ONLY) continue; // keeps club presets' 40 Hz weight and 10 kHz air on purpose
      // The rules every Amiga curve keeps: no lift under 50 Hz or above 4 kHz, 1 kHz within 1 dB of flat.
      expect(Math.max(...p.curve!.slice(0, 4), ...p.curve!.slice(24)), p.id).toBeLessThanOrEqual(0);
      expect(Math.abs(p.curve![17]), p.id).toBeLessThanOrEqual(1);
    }
    const band = (type: string, id: string, param: string) => eqPresetBands(type, id).find((b) => b.param === param)!.value;
    expect(band('GEQ31', 'amiga-bass-boost', 'band_6')).toBe(5); // 80 Hz
    expect(band('EQ8Band', 'amiga-bass-boost', 'hpFreq')).toBe(30);
    expect(band('EQ8Band', 'amiga-bass-boost', 'lowShelfGain')).toBeGreaterThan(3); // 60 Hz, between +2 and +4
    expect(band('EQ3', 'amiga-warm-tape', 'high')).toBe(-5); // 8 kHz
  });

  it('each Amiga curve is a master FX preset: one 31-band EQ with that curve and headroom for its lift', () => {
    for (const p of EQ_PRESETS.filter((x) => x.id.startsWith('amiga-') && x.id !== HEAD_ONLY)) {
      const fx = FX_PRESETS.find((x) => x.name === p.label);
      expect(fx, p.label).toBeDefined();
      expect(fx!.tags).toContain('Amiga');
      expect(fx!.effects.map((e) => e.type)).toEqual(['GEQ31']);
      expect(Object.keys(fx!.effects[0].parameters)).toHaveLength(31);
      p.curve!.forEach((db, i) => expect(fx!.effects[0].parameters[`band_${i}`], `${p.label} band ${i}`).toBe(db));
      expect(fx!.gainCompensationDb, p.label).toBeLessThanOrEqual(-Math.max(...p.curve!) + 1);
    }
  });
});
