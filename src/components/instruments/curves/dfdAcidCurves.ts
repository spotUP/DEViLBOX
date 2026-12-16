/**
 * dfdAcidCurves.ts - one plot per DFD Acid Engine section. Every law is taken from dfd-acid-wasm/upstream/dfd_acid.h
 * (DFD ACID ENGINE by drophlex, GPL-3.0): ladder g/k/comp, filter envelope, Drive2 + fold shapers, oscillator mix,
 * dynamic filter sweep.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

export type DfdAcidGroup = 'sound' | 'voice' | 'dirty' | 'fx';
export interface DfdAcidPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear', height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale, series: () => [] });

/** 4-pole ladder magnitude in dB: 1 / ((1 + jx)^4 + k), k = res * 4.2, makeup comp = 1 + res * 1.6 */
export function ladderDb(hz: number, cutoff: number, res: number): number {
  const x = hz / cutoff;
  let re = 1, im = 0;
  for (let i = 0; i < 4; i++) [re, im] = [re - im * x, im + re * x];
  re += res * 4.2;
  return 20 * Math.log10((1 + res * 1.6) / Math.hypot(re, im));
}

/** Filter envelope: cutoff * 2^(envmod * 5.5 * exp(-t / decay)), clamped to the engine's 12 kHz ceiling */
export const envCutoff = (t: number, cutoff: number, envmod: number, decay: number): number =>
  Math.min(20000, cutoff * 2 ** (envmod * 5.5 * Math.exp(-t / decay)));

/** Drive2 then the Filth wavefolder, as the voice chain applies them */
export function dirtyShape(x: number, drive2: number, fold: number): number {
  const g = 1 + drive2 * 14, o = 0.15 * drive2;
  let y = Math.tanh(x * g + o) - Math.tanh(o);
  y /= (1 + drive2 * 1.5) * 0.5 + 0.5;
  const f = Math.sin(Math.max(-8, Math.min(8, y * (1 + fold * 6))) * Math.PI / 2);
  return y * (1 - fold) + f * fold;
}

/** Oscillator: saw * (1 - wave) + pulse(pw) * wave, plus the square sub one octave down; phase in cycles */
export function oscSample(phase: number, wave: number, pw: number, sub: number): number {
  const p = phase - Math.floor(phase);
  const saw = 2 * p - 1, pulse = p < pw ? 1 : -1;
  const sp = phase / 2 - Math.floor(phase / 2);
  return saw * (1 - wave) + pulse * wave + (sp < 0.5 ? 1 : -1) * sub;
}

/** Dynamic filter cutoff for LFO level l in 0..1: 200 * 2^(l * depth * 6.5 + 1.5 * (1 - depth)) */
export const dynCutoff = (l: number, depth: number): number => 200 * 2 ** (l * depth * 6.5 + 1.5 * (1 - depth));

export function dfdAcidPlots(get: (key: string) => number, colors: string[]): Record<DfdAcidGroup, DfdAcidPlot[]> {
  const [a, b] = [colors[0] ?? '', colors[1] ?? colors[0] ?? ''];
  const cutoff = get('cutoff'), res = get('res'), envmod = get('envmod'), decay = get('decay');
  const freqs = logFrequencies(96, 20, 20000);
  const times = linspace(0, 1.5, 96);
  const phases = linspace(0, 2, 192);
  const xs = linspace(-1, 1, 96);
  const cyc = linspace(0, 1, 96);
  const depth = get('dyn_depth');
  return {
    sound: [
      { curve: curve('Ladder Filter', [20, 20000], [-48, 24], 'log'),
        series: [{ points: freqs.map((f) => [f, Math.max(-48, ladderDb(f, cutoff, res))]), color: a, fill: true }],
        readout: `${fmtHz(cutoff)} / Resonance ${Math.round(res * 100)}%` },
      { curve: curve('Filter Envelope', [0, 1.5], [0, 20000]),
        series: [
          { points: times.map((t) => [t, envCutoff(t, cutoff, envmod, decay)]), color: a },
          { points: times.map((t) => [t, envCutoff(t, cutoff, Math.min(1, envmod + get('accent') * 0.5), 0.2)]), color: b },
        ],
        readout: `${fmtMs(decay * 1000)} / Accent ${fmtMs(200)}` },
    ],
    voice: [
      { curve: curve('Oscillator', [0, 2], [-2.2, 2.2]),
        series: [{ points: phases.map((p) => [p, oscSample(p, get('wave'), get('pw'), get('sub'))]), color: a }],
        readout: `Wave ${Math.round(get('wave') * 100)}% / Sub ${Math.round(get('sub') * 100)}%` },
    ],
    dirty: [
      { curve: curve('Overdrive and Filth', [-1, 1], [-1.2, 1.2]),
        series: [{ points: xs.map((x) => [x, dirtyShape(x, get('drive2'), get('fold'))]), color: a }],
        readout: `Overdrive ${Math.round(get('drive2') * 100)}% / Filth ${Math.round(get('fold') * 100)}%` },
    ],
    fx: [
      { curve: curve('Dynamic Filter Sweep', [0, 1], [100, 20000]),
        series: [{ points: cyc.map((t) => [t, dynCutoff(0.5 - 0.5 * Math.cos(2 * Math.PI * t), depth)]), color: b, fill: true }],
        readout: `${fmtHz(dynCutoff(0, depth))} to ${fmtHz(dynCutoff(1, depth))}` },
    ],
  };
}
