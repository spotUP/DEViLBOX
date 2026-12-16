/**
 * bass303Curves.ts - what the Bass303 knobs do, as plot lines. Laws are the engine's own
 * (bass303-wasm/upstream/bass303.c, the fm1-loom acid voice by Charles Vestal, MPL-2.0, after Open303):
 * - bass303_cutoff_hz: pot v 0..127; v >= 64 is the stock 303 law 314 * 2^(v * 2.930586688 / 127) (874 Hz .. 2.39 kHz),
 *   below that 60 * 2^(v * 3.864561240 / 64) (60 Hz .. 874 Hz).
 * - resonance (1 - exp(-3n)) / 0.950212932; filter envelope decay 200 * 2^(n log2 10) ms; accent decay 30 + 2970n ms;
 *   soft attack (the first RC follower) 0.3 * 2^(n log2 10000) ms; amp decay 30 + 2970n ms; slide 0.2 * (2 + 358n) ms.
 * - tune 440 + (v - 64) * 0.625 Hz; low cut (feedback high-pass) 350 * 2^(-n log2 3.5) Hz.
 * - square: 0.5 * (tanh(F * (2p - 1) + 4.37) + dc), F = db2lin(25 + 55 * shaper), inverted; saw falls -1..1.
 * - Soft drive: tanh(g x + 0.15) - 0.14888503, g = db2lin(24 * drive), make-up 1 / (1 + (1 - 1/g)^2).
 *
 * Inputs are knob values 0..1. Two plots are approximations and say so: the filter response (an ideal 4-pole ladder
 * with resonance feedback and the low-cut one-pole, not the engine's diode-ladder model) and the RAT transfer
 * (op-amp gain then a soft clipper, without the op-amp's frequency shaping).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const db2lin = (db: number): number => Math.pow(10, db / 20);
const pot = (n: number): number => Math.round(clamp01(n) * 127);

export const cutoffHz = (n: number): number => {
  const v = pot(n);
  return v >= 64 ? 314 * Math.pow(2, (v * 2.930586688) / 127) : 60 * Math.pow(2, (v * 3.86456124) / 64);
};
export const resonanceAmount = (n: number): number => (1 - Math.exp(-3 * clamp01(n))) / 0.950212932;
export const decayMs = (n: number): number => 200 * Math.pow(2, clamp01(n) * 3.321928095);
export const accentDecayMs = (n: number): number => 30 + 2970 * clamp01(n);
export const softAttackMs = (n: number): number => 0.3 * Math.pow(2, clamp01(n) * 13.28771238);
export const ampDecayMs = (n: number): number => 30 + 2970 * clamp01(n);
export const slideMs = (n: number): number => 0.2 * (2 + 358 * clamp01(n));
export const tuneHz = (n: number): number => 440 + (pot(n) - 64) * 0.625;
export const lowCutHz = (n: number): number => 350 * Math.pow(2, -clamp01(n) * 1.807354922);

/** One cycle of the oscillator at phase p 0..1. */
export function oscillator(wave: number, shaper: number, p: number): number {
  if (wave < 0.5) {
    const t = (p + 0.5) % 1;
    return -(2 * t - 1);
  }
  const F = db2lin(25 + 55 * clamp01(shaper));
  const O = 4.37;
  const lncosh = (x: number) => Math.abs(x) + Math.log1p(Math.exp(-2 * Math.abs(x))) - Math.LN2;
  const dc = -(lncosh(F + O) - lncosh(F - O)) / (2 * F);
  return -(Math.tanh(F * (2 * p - 1) + O) + dc);
}

/** Drive transfer: driveType 0 Off, 0.5 Soft, 1 RAT (approximate). */
export function driveTransfer(drive: number, driveType: number, x: number): number {
  if (driveType < 0.25) return x;
  if (driveType < 0.75) {
    const g = db2lin(24 * clamp01(drive));
    const h = 1 - 1 / g;
    return (Math.tanh(g * x + 0.15) - 0.14888503) / (1 + h * h);
  }
  const y = x * (1 + Math.max(drive, 0.001) * 2306.231) * 1.877;
  return (y / Math.pow(1 + y ** 4, 0.25)) * 0.3204805;
}

/** Approximate filter magnitude in dB at f: 4-pole ladder with feedback k = 3.9 * resonance, then the low-cut one-pole. */
export function filterResponseDb(cutoff: number, resonance: number, lowCut: number, f: number): number {
  const fc = cutoffHz(cutoff);
  const k = 3.9 * resonanceAmount(resonance);
  const w = f / fc;
  // g = 1 / (1 + jw); g^4 as complex number via polar form
  const mag = Math.pow(1 + w * w, -2);
  const ph = -4 * Math.atan(w);
  const re = mag * Math.cos(ph), im = mag * Math.sin(ph);
  const dRe = 1 + k * re, dIm = k * im;
  const ladder = mag / Math.hypot(dRe, dIm);
  const r = f / lowCutHz(lowCut);
  const hp = r / Math.sqrt(1 + r * r);
  return 20 * Math.log10(Math.max(1e-6, ladder * hp * (1 + k)));
}

export interface Bass303Plot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }
export type Bass303Group = 'filter' | 'envelope' | 'engine' | 'drive';

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear', height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale, series: () => [] });

/** Each section's plots. `get` reads a knob value 0..1 by config key. `colors` are theme colours for the series, in order. */
export function bass303Plots(get: (key: string) => number, colors: readonly string[]): Record<Bass303Group, Bass303Plot[]> {
  const [c0, c1] = [colors[0] ?? '', colors[1] ?? colors[0] ?? ''];
  const fs = logFrequencies(96, 20, 20000);
  const fc = cutoffHz(get('cutoff'));

  const atk = softAttackMs(get('softAttack'));
  const dec = decayMs(get('decay'));
  const accDec = accentDecayMs(get('accentDecay'));
  const envEnd = Math.max(dec, accDec) * 3;
  const ts = linspace(0, envEnd, 96);
  const rise = (t: number) => 1 - Math.exp(-t / Math.max(atk, 1e-3));
  const envMod = get('envMod'), accent = get('accent');

  const ampDec = ampDecayMs(get('ampDecay'));
  const ampTs = linspace(0, ampDec * 3, 64);

  const wave = get('wave'), shaper = get('shaper');
  const ps = linspace(0, 2, 128);

  const drive = get('drive'), driveType = get('driveType');
  const xs = linspace(-1, 1, 97);
  const driveName = driveType < 0.25 ? 'Off' : driveType < 0.75 ? 'Soft' : 'RAT (approximate)';

  return {
    filter: [{
      curve: curve('Filter Response (approximate)', [20, 20000], [-48, 24], 'log'),
      series: [{ points: fs.map(f => [f, filterResponseDb(get('cutoff'), get('resonance'), get('lowCut'), f)]), color: c0, fill: true }],
      readout: `${fmtHz(fc)} / Low Cut ${fmtHz(lowCutHz(get('lowCut')))}`,
    }],
    envelope: [
      {
        curve: curve('Filter Envelope', [0, envEnd], [0, 1.05]),
        series: [
          { points: ts.map(t => [t, envMod * rise(t) * Math.exp(-t / dec)]), color: c0 },
          { points: ts.map(t => [t, Math.min(1, envMod + accent * (1 - envMod)) * rise(t) * Math.exp(-t / accDec)]), color: c1 },
        ],
        readout: `${fmtMs(dec)} / Accent ${fmtMs(accDec)}`,
      },
      {
        curve: curve('Amplitude Envelope', [0, ampDec * 3], [0, 1.05]),
        series: [{ points: ampTs.map(t => [t, Math.exp(-t / ampDec)]), color: c0, fill: true }],
        readout: `${fmtMs(ampDec)} / Slide ${fmtMs(slideMs(get('slide')))}`,
      },
    ],
    engine: [{
      curve: curve('Waveform (two cycles)', [0, 2], [-1.2, 1.2]),
      series: [{ points: ps.map(p => [p, oscillator(wave, shaper, p % 1)]), color: c0 }],
      readout: `${wave < 0.5 ? 'Saw' : 'Square'} / A4 ${tuneHz(get('tune')).toFixed(1)} Hz`,
    }],
    drive: [{
      curve: curve('Drive Transfer', [-1, 1], [-1.2, 1.2]),
      series: [{ points: xs.map(x => [x, driveTransfer(drive, driveType, x)]), color: c0 }],
      readout: `${driveName} / ${Math.round(drive * 100)}%`,
    }],
  };
}
