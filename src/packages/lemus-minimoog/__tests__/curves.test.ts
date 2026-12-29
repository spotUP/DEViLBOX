/** The Minimoog plots against the figures lemus measured on its circuit (machines/minimoog/docs/circuit/contour.md, docs/model.md). */
import { describe, expect, it } from 'vitest';
import { contourPoints, contourTimes, minimoogPlots, NARROW, SQUARE, timePotOhms, waveform, WIDE } from '../curves';
import { MINIMOOG } from '../machine';

const dialOf = (ohms: number): number => { let lo = 0, hi = 10; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (timePotOhms(mid) < ohms) lo = mid; else hi = mid; } return lo; };

describe('Minimoog curves', () => {
  it('reads the TIME pots by their taper', () => {
    expect(timePotOhms(0.9)).toBe(0);
    expect(timePotOhms(6.1)).toBeCloseTo(68e3, 0);
    expect(timePotOhms(10)).toBe(1e6);
  });

  it('gives the contour times and levels of the circuit', () => {
    const middle = dialOf(150e3);
    const filter = contourTimes('f', middle, middle, 5), loudness = contourTimes('l', middle, middle, 5);
    expect(filter.attack).toBeCloseTo(1.125, 2);
    expect(loudness.attack).toBeCloseTo(1.739, 2);
    expect(filter.decayTau).toBeCloseTo(1.49, 1);
    // The attack at 1 Mohm: 7.16 s and 11.24 s measured, the follower's load makes it 5 % shorter
    expect(contourTimes('f', 10, 0, 0).attack / 7.16).toBeCloseTo(1, 1);
    for (const [which, sustain, percent] of [['f', 0, 2], ['f', 5, 37], ['f', 10, 85], ['l', 0, 0], ['l', 5, 33], ['l', 10, 85]] as const) {
      expect(Math.abs(100 * contourTimes(which, 0, 0, sustain).sustain - percent), `${which} ${sustain}`).toBeLessThan(3);
    }
  });

  it('draws a contour that rises to its peak, settles and ends', () => {
    const points = contourPoints(contourTimes('f', 3, 5, 5), true);
    expect(Math.max(...points.map(([, y]) => y))).toBeCloseTo(1, 5);
    expect(points[points.length - 1][1]).toBeLessThan(0.02);
    expect(points.every(([x], i) => i === 0 || x >= points[i - 1][0])).toBe(true);
  });

  it('draws the six wave forms, and the pulse widths upstream measured', () => {
    expect(SQUARE).toBeCloseTo(0.485, 2);
    expect(WIDE).toBeCloseTo(0.302, 2);
    expect(NARROW).toBeCloseTo(0.186, 2);
    for (let wave = 0; wave < 6; wave++) for (const third of [false, true]) {
      const y = Array.from({ length: 1000 }, (_, i) => waveform(i / 1000, wave, third));
      expect(Math.max(...y)).toBeGreaterThan(0.9);
      expect(Math.min(...y)).toBeLessThan(-0.6);
    }
    expect(waveform(0.25, 1, true)).toBeCloseTo(-waveform(0.25, 2, true), 10);
  });

  it('has a plot for five sections of the table', () => {
    const plots = minimoogPlots((key) => MINIMOOG.params.find((p) => p.key === key)?.def ?? 0, ['#fff']);
    for (const section of Object.keys(plots)) expect(MINIMOOG.params.some((p) => p.section === section), section).toBe(true);
    expect(Object.keys(plots)).toHaveLength(5);
  });
});
