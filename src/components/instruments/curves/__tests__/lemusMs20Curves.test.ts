import { describe, it, expect } from 'vitest';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { VCO2_NARROW_WIDTH, envelope1Constants, envelope2Constants, lemusMs20Plots, mgRisePart, vco1PulseWidth, type LemusMs20PlotSection } from '../lemusMs20Curves';

const PARAMS = LEMUS_MACHINES.LemusMs20.params;
const plotsWith = (changes: Record<string, number> = {}) =>
  lemusMs20Plots((key) => {
    const param = PARAMS.find((p) => p.key === key);
    if (!param) throw new Error(`the plots read "${key}", which the table does not hold`);
    return changes[key] ?? param.def;
  }, ['#111111', '#222222', '#333333']);

describe('MS-20 plot laws', () => {
  it('pulse widths and the rise of the modulation generator stay inside one cycle', () => {
    for (let dial = 0; dial <= 10; dial += 0.5) {
      for (const part of [vco1PulseWidth(dial), mgRisePart(dial)]) {
        expect(part, `dial ${dial}`).toBeGreaterThanOrEqual(0);
        expect(part, `dial ${dial}`).toBeLessThanOrEqual(1);
      }
    }
    expect(VCO2_NARROW_WIDTH).toBeGreaterThan(0);
    expect(VCO2_NARROW_WIDTH).toBeLessThan(0.5);
  });
  it('envelope stages grow with their dials', () => {
    const short1 = envelope1Constants(0, 0, 0), long1 = envelope1Constants(10, 10, 10);
    for (const stage of ['delay', 'attack', 'release'] as const) expect(long1[stage], stage).toBeGreaterThan(short1[stage]);
    const short2 = envelope2Constants(0, 0, 0, 5, 0), long2 = envelope2Constants(10, 10, 10, 5, 10);
    for (const stage of ['hold', 'attack', 'release'] as const) expect(long2[stage], stage).toBeGreaterThan(short2[stage]);
  });
  it.each<[LemusMs20PlotSection, string, number, Record<string, number>?]>([
    ['VCO 1', 'vco1_wave', 2], ['VCO 1', 'vco1_pw', 9, { vco1_wave: 2 }], ['VCO 2', 'vco2_wave', 3], ['VCO 2', 'vco2_scale', 3, { vco2_wave: 3 }],
    ['Modulation Generator', 'mg_wave', 9], ['Envelope 1', 'eg1_delay', 9], ['Envelope 1', 'eg1_attack', 9], ['Envelope 1', 'eg1_release', 9],
    ['Envelope 2', 'eg2_hold', 9], ['Envelope 2', 'eg2_attack', 9], ['Envelope 2', 'eg2_decay', 9], ['Envelope 2', 'eg2_sustain', 2], ['Envelope 2', 'eg2_release', 9],
  ])('the %s plot moves with %s', (section, key, value, base = {}) => {
    const now = base[key] ?? PARAMS.find((p) => p.key === key)?.def;
    const other = now === value ? 1 : value;
    expect(JSON.stringify(plotsWith({ ...base, [key]: other })[section])).not.toBe(JSON.stringify(plotsWith(base)[section]));
  });
  it('every point of every plot is a number', () => {
    for (const wave of [0, 1, 2, 3]) {
      for (const plot of Object.values(plotsWith({ vco1_wave: wave, vco2_wave: wave }))) {
        for (const series of plot.series) expect(series.points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))).toBe(true);
      }
    }
  });
});
