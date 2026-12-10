/**
 * Amiga Sound Enhancer: the fitted biquad tables must follow the simulated
 * circuit H(f, x) within 1 dB up to 18 kHz at every 5 % step, at 44.1 kHz and
 * 48 kHz. Reference values come from the circuit simulation in
 * thoughts/shared/research/2026-12-10-amiga-sound-enhancer-response.md.
 */
import { describe, it, expect } from 'vitest';
import { amigaEnhancerBands } from '../AmigaSoundEnhancerEffect';

type Coefs = [number, number, number, number, number, number];

// Web Audio biquad formulas (RBJ cookbook, shelf slope S = 1).
function biquad(kind: 'lowshelf' | 'peaking' | 'highshelf', f: number, gainDb: number, q: number, fs: number): Coefs {
  const A = Math.pow(10, gainDb / 40);
  const w = 2 * Math.PI * f / fs;
  const c = Math.cos(w);
  const s = Math.sin(w);
  if (kind === 'peaking') {
    const a = s / (2 * q);
    return [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A];
  }
  const sa = 2 * Math.sqrt(A) * (s / Math.SQRT2);
  if (kind === 'lowshelf') {
    return [A * ((A + 1) - (A - 1) * c + sa), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - sa),
      (A + 1) + (A - 1) * c + sa, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - sa];
  }
  return [A * ((A + 1) + (A - 1) * c + sa), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - sa),
    (A + 1) - (A - 1) * c + sa, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - sa];
}

function magDb([b0, b1, b2, a0, a1, a2]: Coefs, f: number, fs: number): number {
  const w = 2 * Math.PI * f / fs;
  const re = (k0: number, k1: number, k2: number): number => k0 + k1 * Math.cos(w) + k2 * Math.cos(2 * w);
  const im = (k1: number, k2: number): number => -(k1 * Math.sin(w) + k2 * Math.sin(2 * w));
  const num = Math.hypot(re(b0, b1, b2), im(b1, b2));
  const den = Math.hypot(re(a0, a1, a2), im(a1, a2));
  return 20 * Math.log10(num / den);
}

/** Response in dB of the effect's wet path, clamped the same way the effect clamps its AudioParams. */
function responseDb(amount: number, fs: number, f: number): number {
  const [g, lsF, lsG, pkF, pkG, pkQ, hsF, hsG] = amigaEnhancerBands(amount, fs);
  const ny = fs / 2 * 0.999;
  const cl = (v: number): number => Math.min(Math.max(v, 10), ny);
  return g + magDb(biquad('lowshelf', cl(lsF), lsG, 0, fs), f, fs)
    + magDb(biquad('peaking', cl(pkF), pkG, pkQ, fs), f, fs)
    + magDb(biquad('highshelf', cl(hsF), hsG, 0, fs), f, fs);
}

// Circuit H(f, x) in dB, x = 1 - amount / 100, simulated by nodal analysis.
const FREQS = [20, 27, 36, 49, 65, 88, 118, 159, 213, 286, 385, 518, 696, 935, 1257, 1689, 2271, 3052, 4102, 5514, 7412, 9963, 13391, 18000];
const H_DB: number[][] = [
  [4.91, 4.89, 4.87, 4.82, 4.75, 4.61, 4.41, 4.10, 3.73, 3.34, 3.06, 3.03, 3.38, 4.18, 5.50, 7.35, 9.73, 12.68, 16.39, 21.27, 28.35, 35.18, 29.56, 25.93], // x 0.00
  [4.81, 4.79, 4.77, 4.72, 4.65, 4.51, 4.30, 4.00, 3.61, 3.22, 2.92, 2.87, 3.19, 3.95, 5.22, 7.02, 9.35, 12.25, 15.88, 20.63, 27.38, 33.26, 28.04, 24.18], // x 0.05
  [4.71, 4.69, 4.67, 4.62, 4.55, 4.41, 4.20, 3.89, 3.50, 3.10, 2.79, 2.72, 3.00, 3.71, 4.93, 6.67, 8.94, 11.76, 15.29, 19.84, 26.13, 31.35, 26.69, 22.62], // x 0.10
  [4.61, 4.60, 4.57, 4.52, 4.45, 4.31, 4.10, 3.78, 3.39, 2.98, 2.65, 2.56, 2.80, 3.48, 4.64, 6.31, 8.51, 11.24, 14.62, 18.93, 24.69, 29.53, 25.51, 21.28], // x 0.15
  [4.51, 4.50, 4.47, 4.42, 4.35, 4.21, 3.99, 3.68, 3.28, 2.86, 2.52, 2.40, 2.61, 3.24, 4.34, 5.94, 8.05, 10.67, 13.90, 17.93, 23.17, 27.78, 24.49, 20.12], // x 0.20
  [4.41, 4.40, 4.37, 4.32, 4.25, 4.11, 3.89, 3.57, 3.17, 2.74, 2.39, 2.25, 2.42, 3.00, 4.03, 5.55, 7.57, 10.07, 13.12, 16.86, 21.62, 26.07, 23.58, 19.12], // x 0.25
  [4.31, 4.30, 4.27, 4.23, 4.15, 4.01, 3.79, 3.47, 3.06, 2.62, 2.25, 2.09, 2.23, 2.75, 3.72, 5.16, 7.07, 9.44, 12.29, 15.75, 20.06, 24.39, 22.76, 18.26], // x 0.30
  [4.21, 4.20, 4.18, 4.13, 4.05, 3.91, 3.69, 3.36, 2.95, 2.50, 2.12, 1.94, 2.04, 2.51, 3.40, 4.75, 6.56, 8.78, 11.43, 14.60, 18.52, 22.72, 21.98, 17.51], // x 0.35
  [4.12, 4.10, 4.08, 4.03, 3.95, 3.81, 3.59, 3.26, 2.84, 2.39, 1.99, 1.78, 1.85, 2.27, 3.09, 4.34, 6.03, 8.10, 10.54, 13.44, 17.00, 21.04, 21.21, 16.86], // x 0.40
  [4.02, 4.00, 3.98, 3.93, 3.85, 3.71, 3.49, 3.16, 2.73, 2.27, 1.86, 1.63, 1.66, 2.02, 2.77, 3.92, 5.48, 7.39, 9.63, 12.26, 15.49, 19.34, 20.40, 16.29], // x 0.45
  [3.92, 3.91, 3.88, 3.83, 3.75, 3.61, 3.39, 3.05, 2.63, 2.15, 1.73, 1.48, 1.48, 1.78, 2.45, 3.50, 4.92, 6.67, 8.70, 11.07, 13.99, 17.62, 19.47, 15.80], // x 0.50
  [3.82, 3.81, 3.78, 3.73, 3.65, 3.51, 3.28, 2.95, 2.52, 2.04, 1.61, 1.33, 1.29, 1.54, 2.12, 3.07, 4.36, 5.93, 7.76, 9.88, 12.50, 15.88, 18.37, 15.36], // x 0.55
  [3.73, 3.71, 3.69, 3.64, 3.56, 3.41, 3.18, 2.85, 2.41, 1.93, 1.48, 1.18, 1.11, 1.30, 1.81, 2.64, 3.78, 5.19, 6.80, 8.67, 11.01, 14.11, 17.03, 14.94], // x 0.60
  [3.63, 3.62, 3.59, 3.54, 3.46, 3.31, 3.09, 2.74, 2.31, 1.81, 1.36, 1.04, 0.93, 1.07, 1.49, 2.21, 3.21, 4.43, 5.84, 7.47, 9.52, 12.31, 15.44, 14.47], // x 0.65
  [3.53, 3.52, 3.49, 3.44, 3.36, 3.21, 2.99, 2.64, 2.20, 1.70, 1.23, 0.90, 0.75, 0.84, 1.18, 1.78, 2.63, 3.68, 4.87, 6.26, 8.03, 10.48, 13.58, 13.85], // x 0.70
  [3.44, 3.42, 3.40, 3.35, 3.26, 3.12, 2.89, 2.54, 2.10, 1.59, 1.11, 0.75, 0.58, 0.61, 0.87, 1.36, 2.06, 2.93, 3.92, 5.06, 6.53, 8.62, 11.50, 12.89], // x 0.75
  [3.34, 3.33, 3.30, 3.25, 3.17, 3.02, 2.79, 2.44, 1.99, 1.48, 0.99, 0.62, 0.41, 0.39, 0.57, 0.95, 1.50, 2.19, 2.97, 3.87, 5.04, 6.74, 9.23, 11.37], // x 0.80
  [3.24, 3.23, 3.20, 3.15, 3.07, 2.92, 2.69, 2.34, 1.89, 1.37, 0.87, 0.48, 0.24, 0.18, 0.28, 0.54, 0.95, 1.46, 2.04, 2.72, 3.58, 4.87, 6.84, 9.16], // x 0.85
  [3.15, 3.14, 3.11, 3.06, 2.97, 2.82, 2.59, 2.24, 1.79, 1.26, 0.75, 0.35, 0.08, -0.03, -0.00, 0.16, 0.43, 0.77, 1.16, 1.61, 2.18, 3.05, 4.42, 6.35], // x 0.90
  [3.05, 3.04, 3.01, 2.96, 2.88, 2.73, 2.49, 2.14, 1.68, 1.16, 0.64, 0.21, -0.07, -0.23, -0.27, -0.21, -0.07, 0.11, 0.33, 0.58, 0.90, 1.38, 2.15, 3.35], // x 0.95
  [2.96, 2.94, 2.92, 2.87, 2.78, 2.63, 2.40, 2.04, 1.58, 1.05, 0.52, 0.09, -0.23, -0.42, -0.52, -0.56, -0.54, -0.49, -0.42, -0.33, -0.20, 0.00, 0.34, 0.88], // x 1.00
];

// Research doc response table (amount % -> dB at 31, 63, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz).
const TABLE_FREQS = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const RESEARCH: Record<number, number[]> = {
  100: [4.89, 4.76, 4.36, 3.51, 3.02, 4.44, 8.64, 16.04, 30.72, 27.13],
  75: [4.39, 4.26, 3.84, 2.93, 2.25, 3.19, 6.65, 12.83, 22.99, 20.80],
  50: [3.90, 3.76, 3.33, 2.37, 1.50, 1.90, 4.27, 8.52, 14.87, 17.60],
  25: [3.41, 3.28, 2.83, 1.82, 0.79, 0.65, 1.74, 3.83, 7.00, 12.91],
  0: [2.93, 2.79, 2.34, 1.30, 0.13, -0.45, -0.55, -0.43, -0.16, 0.64],
};

describe('Amiga Sound Enhancer fit', () => {
  for (const fs of [44100, 48000]) {
    it(`follows H(f, x) within 1 dB up to 18 kHz at every 5 % step at ${fs} Hz`, () => {
      for (let k = 0; k <= 20; k++) {
        const amount = 100 - k * 5;
        FREQS.forEach((f, i) => {
          const err = Math.abs(responseDb(amount, fs, f) - H_DB[k][i]);
          expect(err, `amount ${amount} % at ${f} Hz`).toBeLessThanOrEqual(1);
        });
      }
    });

    it(`matches the research response table at ${fs} Hz`, () => {
      for (const [amount, row] of Object.entries(RESEARCH)) {
        TABLE_FREQS.forEach((f, i) => {
          const err = Math.abs(responseDb(Number(amount), fs, f) - row[i]);
          expect(err, `amount ${amount} % at ${f} Hz`).toBeLessThanOrEqual(1);
        });
      }
    });
  }

  it('Amount 0 % is near flat apart from the fixed bass shelf, Amount 100 % peaks near 9.7 kHz', () => {
    expect(Math.abs(responseDb(0, 48000, 4000))).toBeLessThan(1);
    expect(responseDb(100, 48000, 9700)).toBeGreaterThan(34);
  });
});
