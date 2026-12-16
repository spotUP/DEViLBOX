import { describe, expect, it } from 'vitest';
import { CHORDISM_PARAMS } from '@/engine/chordism/chordismParams';
import {
  chordIntervals, chordismPlots, cutoffToHz, envSeconds, envelopePoints, filterDb, lfoHz, lfoSample, morphView,
  oscSample, scaleQuantize, type ChordismVoicing,
} from '../chordismCurves';

const voicing: ChordismVoicing = {
  chord: 6, spread: 0.5, rotation: 0, tuningMode: 0, intervals: [4, 7, 12], scaleIndex: 0, scaleRoot: 0,
  mapChords: new Array<number>(12).fill(3), root: 60,
};

describe('chordismCurves (chd.c laws)', () => {
  it('voices the chord: table, spread, rotation, intervals, map, scale snap', () => {
    expect(chordIntervals(voicing)).toEqual([0, 4, 7, 12]);
    expect(chordIntervals({ ...voicing, spread: 1 })).toEqual([0, 8, 14, 24]);
    expect(chordIntervals({ ...voicing, spread: 0.25 })).toEqual([0, 2, 3, 6]); // C truncation
    expect(chordIntervals({ ...voicing, rotation: 0.3 })).toEqual([4, 7, 12, 0]);
    expect(chordIntervals({ ...voicing, tuningMode: 1, intervals: [-5, 3, 10] })).toEqual([0, -5, 3, 10]);
    expect(chordIntervals({ ...voicing, tuningMode: 2 })).toEqual([0, 3, 7, 10]);
    // Major chord snapped to C minor: the major third (pitch class 4) ties between 3 and 5, the first wins.
    expect(chordIntervals({ ...voicing, scaleIndex: 2 })).toEqual([0, 3, 7, 12]);
    expect(scaleQuantize(-1, 1, 0)).toBe(-1); // B below C stays in its own octave
  });

  it('draws the oscillator shapes', () => {
    expect(oscSample(0, 0.3, 0.5)).toBe(0);
    expect(oscSample(1, 0.25, 0)).toBeCloseTo(1);
    expect(oscSample(1, 0.25, 0.2)).toBeCloseTo(0); // 2 * sine folds back from 2 to 0
    expect(oscSample(2, 0.5, 0)).toBeCloseTo(1); // triangle peak in the middle
    expect(oscSample(2, 0.25, 0.5)).toBeCloseTo(1); // shape moves the peak forward
    expect(oscSample(3, 0.75, 0)).toBeCloseTo(0.5);
    expect(oscSample(4, 0.4, 0.5)).toBe(1); // square at shape 0.5: pulse width 0.5
    expect(oscSample(5, 0.4, 0.5)).toBe(-1); // pulse: width 0.16
    expect(oscSample(6, 0.25, 0)).toBeCloseTo(0.5); // one harmonic, half level
  });

  it('places the voices: morph levels and stereo', () => {
    expect(morphView(0, 1, 0, 1, 0)).toEqual({ gains: [1, 1, 1, 1], pans: [0.5, 0.5, 0.5, 0.5] });
    expect(morphView(1 / 15, 0.5, 0, 0, 1).gains.map((g) => +g.toFixed(3))).toEqual([0.6, 0.75, 0.9, 1]);
    expect(morphView(0, 0, 0, 0, 1).pans.map((p) => +p.toFixed(3))).toEqual([0, 0.333, 0.667, 1]);
    expect(morphView(0, 0, 1 / 15, 1, 0).pans.map((p) => +p.toFixed(3))).toEqual([0, 0.35, 0.65, 1]);
  });

  it('follows the filter', () => {
    expect(cutoffToHz(0)).toBeCloseTo(20);
    expect(cutoffToHz(1)).toBeCloseTo(20000, -1);
    const fc = cutoffToHz(0.5);
    // Ladder, no resonance: passband at the output gain 1.6, four poles at the cutoff = -12 dB below it.
    expect(filterDb(0, false, 0.5, 0, 20)).toBeCloseTo(20 * Math.log10(1.6), 1);
    expect(filterDb(0, false, 0.5, 0, fc)).toBeCloseTo(20 * Math.log10(1.6) - 12.04, 1);
    // Resonance lifts the cutoff against the passband.
    const lift = (res: number) => filterDb(0, false, 0.5, res, fc) - filterDb(0, false, 0.5, res, 20);
    expect(lift(0.9)).toBeGreaterThan(lift(0) + 10);
    // High pass: 12 dB an octave, 24 with the slope switch; band pass peaks at the cutoff.
    const octave = (slope24: boolean) => filterDb(1, slope24, 0.7, 0, 40) - filterDb(1, slope24, 0.7, 0, 20);
    expect(octave(false)).toBeCloseTo(12.04, 0);
    expect(octave(true)).toBeCloseTo(24.08, 0);
    expect(filterDb(2, false, 0.5, 0.5, fc)).toBeGreaterThan(filterDb(2, false, 0.5, 0.5, fc * 2));
    expect(filterDb(2, false, 0.5, 0.5, fc)).toBeGreaterThan(filterDb(2, false, 0.5, 0.5, fc / 2));
  });

  it('times the envelopes and the LFOs', () => {
    expect(envSeconds(0)).toBeCloseTo(0.001);
    expect(envSeconds(1)).toBeCloseTo(16);
    expect(lfoHz(0)).toBeCloseTo(0.02);
    expect(lfoHz(1)).toBeCloseTo(50, 1);
    expect([0, 0.5].map((p) => lfoSample(0, p))).toEqual([1, -1]);
    expect(lfoSample(1, 0.75)).toBe(0.5);
    expect(lfoSample(2, 0.75)).toBe(-0.5);
    expect(lfoSample(3, 0.75)).toBe(-1);

    const end = (points: Array<[number, number]>) => points[points.length - 1][0];
    const ad = envelopePoints(0, 0.1, 1, 0.5);
    const asr = envelopePoints(1, 0.1, 1, 0.5);
    const loop = envelopePoints(2, 0.1, 1, 0.5);
    expect(ad[1]).toEqual([0.1, 1]);
    expect(end(asr) - end(ad)).toBeCloseTo(0.5); // only Attack Sustain Release holds
    expect(end(loop)).toBeCloseTo(2 * end(ad)); // Loop: a second round
    const oneRelease = ad.find(([t]) => t >= 1.1);
    expect(oneRelease?.[1]).toBeLessThan(0.01); // one release time = e^-5
  });

  it('builds every plot from the parameter table defaults, finite, and moves with a knob', () => {
    const values = new Map(CHORDISM_PARAMS.map((d) => [d.key, d.def]));
    const get = (key: string): number => {
      const v = values.get(key);
      if (v === undefined) throw new Error(`no Chordism parameter ${key}`);
      return v;
    };
    const colors = ['#000001', '#000002', '#000003', '#000004'];
    const before = chordismPlots(get, colors);
    const all = Object.values(before).flat();
    expect(all.length).toBe(14);
    for (const plot of all) {
      for (const s of plot.series) {
        expect(s.points.length).toBeGreaterThan(1);
        for (const [x, y] of s.points) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
      }
    }
    values.set('filter_cutoff', 3000);
    values.set('vca_drone', 1);
    const after = chordismPlots(get, colors);
    expect(after.filter?.[0].series).not.toEqual(before.filter?.[0].series);
    expect(after.amp?.[0].readout).toBe('Drone: always open');
  });
});
