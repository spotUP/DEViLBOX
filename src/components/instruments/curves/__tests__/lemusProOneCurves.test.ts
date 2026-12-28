import { describe, it, expect } from 'vitest';
import { LEMUS_MACHINES } from '@engine/lemus/lemusMachines';
import { envelopeTimes, filterPoleHz, lemusProOnePlots, lfoHz, pulseWidth, type LemusProOnePlotSection } from '../lemusProOneCurves';

const PARAMS = LEMUS_MACHINES.LemusProOne.params;
const COLORS = ['#111111', '#222222', '#333333'];
const plotsWith = (changes: Record<string, number> = {}) =>
  lemusProOnePlots((key) => changes[key] ?? PARAMS.find((p) => p.key === key)?.def ?? 0, COLORS);

describe('Pro-One plot laws', () => {
  it('the LFO runs from about 0.1 Hz to about 33 Hz over its dial', () => {
    expect(lfoHz(0)).toBeGreaterThan(0.05);
    expect(lfoHz(0)).toBeLessThan(0.2);
    expect(lfoHz(10)).toBeGreaterThan(25);
    expect(lfoHz(10)).toBeLessThan(45);
  });
  it('the filter pole starts near 32 Hz and rises with Cutoff and with the envelope', () => {
    expect(filterPoleHz(0)).toBeGreaterThan(15);
    expect(filterPoleHz(0)).toBeLessThan(70);
    expect(filterPoleHz(10)).toBeGreaterThan(filterPoleHz(5));
    expect(filterPoleHz(5, 10, 5)).toBeGreaterThan(filterPoleHz(5));
  });
  it('envelope stages grow with their dials and the pulse stays a pulse', () => {
    const short = envelopeTimes(0, 0, 5, 0), long = envelopeTimes(10, 10, 5, 10);
    expect(long.attack).toBeGreaterThan(short.attack);
    expect(long.decayTau).toBeGreaterThan(short.decayTau);
    expect(long.releaseTau).toBeGreaterThan(short.releaseTau);
    expect(pulseWidth(5)).toBeGreaterThan(0);
    expect(pulseWidth(5)).toBeLessThan(1);
  });
  // The editor draws these plots straight from its values, so a changed plot here is a moved plot on screen.
  it.each<[LemusProOnePlotSection, string, number]>([
    ['Oscillator A', 'osca_pw', 9], ['Oscillator B', 'oscb_tri', 1], ['Filter', 'cutoff', 9], ['Filter', 'resonance', 9],
    ['Filter Envelope', 'filt_d', 9], ['Amplifier Envelope', 'amp_r', 9], ['LFO', 'lfo_freq', 9],
  ])('the %s plot moves with %s', (section, key, value) => {
    const param = PARAMS.find((p) => p.key === key);
    expect(param, key).toBeDefined();
    const other = param?.def === value ? 0 : value;
    expect(JSON.stringify(plotsWith({ [key]: other })[section])).not.toBe(JSON.stringify(plotsWith()[section]));
  });
});
