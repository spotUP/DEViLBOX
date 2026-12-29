import { describe, expect, it } from 'vitest';
import { cutoffHz, envelopePoints, lfoHz, matrixPlots, oscillatorValue, type MatrixPlotSection } from '../curves';
import { PARAMS } from '../machine';

const plotsWith = (changes: Record<string, number> = {}) => matrixPlots((key) => changes[key] ?? PARAMS.find((p) => p.key === key)?.def ?? 0, ['#111111', '#222222']);

describe('Matrix-1000 plot laws', () => {
  it('the cutoff moves in semitones: value 60 is close to middle C, twelve steps are an octave', () => {
    expect(cutoffHz(60)).toBeGreaterThan(230);
    expect(cutoffHz(60)).toBeLessThan(290);
    expect(cutoffHz(72) / cutoffHz(60)).toBeCloseTo(2, 0);
  });
  it('the LFO runs from below 0.1 Hz to about 19 Hz', () => {
    expect(lfoHz(0)).toBeLessThan(0.1);
    expect(lfoHz(63)).toBeGreaterThan(18);
    expect(lfoHz(63)).toBeLessThan(21);
  });
  it('shape 0 is a sawtooth, 63 a triangle, and envelope stages grow with their values', () => {
    expect(oscillatorValue(0.99, 2, 0, 31)).toBeGreaterThan(0.45);
    expect(oscillatorValue(0.99, 2, 63, 31)).toBeLessThan(-0.4);
    const stages = { delay: 0, attack: 10, decay: 10, sustain: 30, release: 10 };
    expect(envelopePoints({ ...stages, attack: 50 }).attackMs).toBeGreaterThan(envelopePoints(stages).attackMs);
    expect(envelopePoints({ ...stages, release: 50 }).releaseMs).toBeGreaterThan(envelopePoints(stages).releaseMs);
  });
  it.each<[MatrixPlotSection, string, number]>([
    ['Oscillator 1', 'osc1_shape', 40], ['Oscillator 2', 'osc2_wave', 3], ['Filter', 'cutoff', 50], ['Filter', 'resonance', 50], ['Filter', 'filter_env1', -50],
    ['Envelope 1', 'env1_attack', 40], ['Envelope 2', 'env2_release', 40], ['Envelope 3', 'env3_delay', 40], ['LFO 1', 'lfo1_wave', 1], ['LFO 2', 'lfo2_speed', 40],
    ['Tracking Generator', 'track_3', 5],
  ])('the %s plot moves with %s', (section, key, value) => {
    const now = plotsWith(key === 'filter_env1' ? { env1_amount: 63 } : {})[section], then = plotsWith({ env1_amount: 63, [key]: value })[section];
    expect(JSON.stringify(then)).not.toBe(JSON.stringify(now));
  });
});
