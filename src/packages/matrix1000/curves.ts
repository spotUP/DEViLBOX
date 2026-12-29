/**
 * curves.ts - what the Matrix-1000 controls do, as plot lines. Every law is the core's own
 * (matrix1000-wasm/upstream/matrixLib): clean/env.cpp (envelope steps), clean/lfo.cpp (speed table and waves),
 * clean/cvFilterAmp.cpp with cem3396.h (cutoff), clean/matrix.cpp (amount table), clean/tracking.cpp, and cem3396.cpp (the
 * wave shaper, the pulse and the four-pole loop).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from '@components/instruments/curves/CurveCanvas';
import { FILTER_DB_MAX, FILTER_DB_MIN, fmtHz, fmtMs, logFrequencies } from '@components/instruments/curves/commonCurveModels';
import { linspace } from '@components/instruments/curves/wasmSubtractiveModels';
import { LFO_WAVE } from './machine';

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Milliseconds between two steps of one voice: the refresh the LFO rate of device.cpp is measured with (5.9466e-4 Hz a level step) */
const BLOCK_MS = 1000 / (2 * 65535 * 5.9466e-4);

/* -------------------------------------------------------------- envelopes --- */

/** env.cpp rate() */
export function envelopeRate(value: number): number {
  const v = clamp(value, 0, 63);
  if (v <= 2) return 254;
  if (v <= 17) return 260 - 10 * v;
  if (v <= 21) return [79, 69, 60, 52][v - 18];
  return 69 - v;
}
/** env.cpp delaySteps() */
const SLOW_DELAY = [49, 53, 58, 63, 69, 75, 82, 89, 97, 106, 126, 137, 149, 162, 177, 193, 210, 229, 256];
const delaySteps = (v: number): number => (v === 0 ? 0 : v <= 44 ? v + 1 : SLOW_DELAY[v - 45]);
/** env.cpp fallStep() */
const fallStep = (d: number, r: number): number => Math.max((((d >> 8) * r) >> 8) * r, (r >> 2) + 1);
const FULL = 65535;

export interface EnvelopeStages { delay: number; attack: number; decay: number; sustain: number; release: number }

/** The envelope 0..1 over milliseconds, stepped as env.cpp steps it: delay, attack, decay, a held part, release. */
export function envelopePoints(e: EnvelopeStages): { points: Array<[number, number]>; attackMs: number; releaseMs: number } {
  const points: Array<[number, number]> = [[0, 0]];
  let step = 0, level = 0;
  const go = (next: number) => { level = next; step++; points.push([step * BLOCK_MS, level / FULL]); };
  for (let i = delaySteps(e.delay); i > 0; i--) go(0);
  const start = step;
  while (level < FULL) go(Math.min(FULL, level + envelopeRate(e.attack) ** 2));
  const attackMs = (step - start) * BLOCK_MS;
  const sustain = e.sustain * 1024;
  while (level > sustain) go(sustain + Math.max(0, level - sustain - fallStep(level - sustain, envelopeRate(e.decay))));
  for (let hold = Math.max(4, Math.round(step * 0.15)); hold > 0; hold--) go(level);
  const released = step;
  while (level > 0) go(Math.max(0, level - fallStep(level, envelopeRate(e.release))));
  return { points, attackMs, releaseMs: (step - released) * BLOCK_MS };
}

/* -------------------------------------------------------------------- LFO --- */

/** lfo.cpp g_step */
const LFO_STEP = [
  44, 62, 74, 88, 102, 116, 132, 148, 168, 172, 192, 214, 242, 276, 312, 356, 410, 462, 520, 586, 656, 720, 780, 830, 886, 936, 992, 1058, 1130, 1192, 1262, 1338,
  1424, 1490, 1560, 1638, 1724, 1820, 1928, 2048, 2184, 2339, 2520, 2730, 2978, 3275, 3450, 3639, 3856, 4096, 4369, 4682, 5042, 5462, 5958, 6554, 7282, 8192, 9363, 10923, 13107, 16384, 21845, 32768,
];
export const lfoHz = (speed: number): number => (LFO_STEP[clamp(Math.round(speed), 0, 63)] * 1000) / (2 * FULL * BLOCK_MS);

/** lfo.cpp lfoWave(), -1..1, at a phase 0..1 that starts at the bottom of the triangle. Random and noise draw one held value a cycle. */
function lfoValue(wave: number, turn: number): number {
  const phase = turn - Math.floor(turn);
  const up = phase < 0.5;
  const saw = phase; // half the level going up, the other half coming down
  switch (wave) {
    case 0: return 2 * (up ? 2 * phase : 2 - 2 * phase) - 1;
    case 1: return 2 * saw - 1;
    case 2: return 1 - 2 * saw;
    case 3: return up ? 1 : 0; // the unit's square runs from 0 up, not around 0
    default: { const x = Math.sin((Math.floor(wave === 5 ? turn * 12 : turn + 0.5) + 1) * 127.1) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; }
  }
}

/* ----------------------------------------------------------------- filter --- */

/** matrix.cpp g_exp, the amount table of the filter routes: 1/8 code at full source */
const AMOUNT = [
  0, 8, 16, 24, 32, 40, 48, 64, 80, 96, 112, 128, 148, 168, 192, 216, 240, 288, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736,
  800, 928, 1056, 1216, 1376, 1568, 1792, 2048, 2336, 2656, 3008, 3456, 3936, 4096, 4608, 5408, 6144, 6816, 8192, 8832, 10240, 12288, 14336, 16384, 18432, 20480, 22528, 24576, 26624, 28672, 30720, 32640,
];
/** A signed route amount at a full source, in filter steps (512 units of cvFilterAmp a step, one semitone) */
export const filterRoute = (amount: number): number => (Math.sign(amount) * 2 * AMOUNT[Math.min(63, Math.abs(Math.round(amount)))]) / 512;
/** cvFilterAmp.cpp vcfValue() for the first voice, then cem3396.h: 1008 Hz at 0 V, 1.721 octaves a volt. No key follow. */
const VCF = [35608, 31441, 27016, 22777, 18444, 14132, 9823, 5514, 1205];
export function cutoffHz(cutoff: number, modulation = 0): number {
  const u = clamp((cutoff - 12 + modulation) * 512, 0, 65534);
  const k = Math.min(7, Math.floor(u / 8192));
  const code = clamp((VCF[k] - ((VCF[k] - VCF[k + 1]) * (u - 8192 * k)) / 8192) / 8, 0, 4095);
  return 1008 * 2 ** (-((code / 4095) * 5.909 - 2.966) * 1.721);
}
/** cvFilterAmp.cpp resonanceCode(), on the 5.42 V of the converter: the loop gain is that voltage (cem3396.cpp), and at 4 the filter oscillates */
export const loopGain = (resonance: number): number =>
  (resonance <= 0 ? 0 : resonance >= 63 ? 5.42 : (8 * (6 * resonance - 1 + Math.floor(resonance / 15)) * 5.42) / 4095);
/** Four equal poles in that loop, against the level with no resonance. The plot stops just below oscillation. */
export function filterDb(hz: number, pole: number, resonance: number): number {
  const k = Math.min(3.95, loopGain(resonance));
  const x = hz / pole;
  const re = 1 - 6 * x * x + x ** 4 + k, im = 4 * x - 4 * x ** 3;
  return clamp(-10 * Math.log10(re * re + im * im), FILTER_DB_MIN, FILTER_DB_MAX);
}

/* ------------------------------------------------------------ oscillators --- */

/** cem3396.cpp: the ramp folds at half its full swing, so shape 0 is a sawtooth and 63 a triangle; cvDco.cpp pulseWidth(): high for (width + 1) / 64 of the ramp */
export function oscillatorValue(phase: number, wave: number, shape: number, width: number, noise = false): number {
  const ramp = (phase * (62 + shape)) / 62; // 1 = the fold
  const sloped = ramp <= 1 ? ramp : 2 - ramp;
  const pulse = phase < (width + 1) / 64 ? 1 : 0;
  return (wave & 2 ? sloped - 0.5 : 0) + (wave & 1 && !noise ? pulse - 0.5 : 0);
}

/* --------------------------------------------------------------- tracking --- */

/** tracking.cpp: five points, straight lines between them; 63 is full scale */
export const trackingPoints = (points: readonly number[]): Array<[number, number]> => points.map((p, i) => [i / 4, p >= 63 ? 1 : (p * 4) / 255]);

/* ------------------------------------------------------------------ plots --- */

export interface MatrixPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }
export const PLOT_SECTIONS = ['Oscillator 1', 'Oscillator 2', 'Filter', 'Envelope 1', 'Envelope 2', 'Envelope 3', 'LFO 1', 'LFO 2', 'Tracking Generator'] as const;
export type MatrixPlotSection = typeof PLOT_SECTIONS[number];

const plot = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number], xScale: 'linear' | 'log' = 'linear'): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale, series: () => [] });
const CYCLES = linspace(0, 2, 400);

/** One plot per section that has a shape to show. `get` reads a table key in panel units. */
export function matrixPlots(get: (key: string) => number, colors: readonly string[]): Record<MatrixPlotSection, MatrixPlot> {
  const [line, second = line] = colors;
  const oscillator = (n: 1 | 2): MatrixPlot => {
    const wave = get(`osc${n}_wave`), noise = wave >= 4;
    const value = (x: number): number => oscillatorValue(x - Math.floor(x), wave, get(`osc${n}_shape`), get(`osc${n}_width`), noise);
    return {
      curve: plot(`Oscillator ${n} waveform`, [0, 2], [-1.1, 1.1]),
      series: [{ points: CYCLES.map((x): [number, number] => [x, value(x)]), color: line }],
      readout: noise ? 'Noise replaces the wave' : `Pulse width ${Math.round(((get(`osc${n}_width`) + 1) / 64) * 100)} %`,
    };
  };
  const envelope = (n: 1 | 2 | 3): MatrixPlot => {
    const { points, attackMs, releaseMs } = envelopePoints({
      delay: get(`env${n}_delay`), attack: get(`env${n}_attack`), decay: get(`env${n}_decay`), sustain: get(`env${n}_sustain`), release: get(`env${n}_release`),
    });
    return {
      curve: plot(`Envelope ${n}`, [0, points[points.length - 1][0]], [0, 1.05]),
      series: [{ points, color: line, fill: true }],
      readout: `Attack ${fmtMs(attackMs)}  Release ${fmtMs(releaseMs)}`,
    };
  };
  const lfo = (n: 1 | 2): MatrixPlot => {
    const wave = get(`lfo${n}_wave`), hz = lfoHz(get(`lfo${n}_speed`));
    return {
      curve: plot(`LFO ${n} waveform`, [0, 2], [-1.1, 1.1]),
      series: [{ points: CYCLES.map((x): [number, number] => [x, lfoValue(wave, x)]), color: line }],
      readout: get(`lfo${n}_sync`) > 0 ? `${LFO_WAVE[wave]}, follows the song` : `${LFO_WAVE[wave]}, ${hz.toFixed(hz < 10 ? 2 : 1)} Hz`,
    };
  };
  const rest = cutoffHz(get('cutoff'));
  const peak = cutoffHz(get('cutoff'), filterRoute(get('filter_env1')) * (get('env1_amount') >= 63 ? 1 : (get('env1_amount') * 4) / 255));
  const response = (pole: number, color: string): CurveSeries =>
    ({ points: logFrequencies(160).map((hz): [number, number] => [hz, filterDb(hz, pole, get('resonance'))]), color });
  return {
    'Oscillator 1': oscillator(1),
    'Oscillator 2': oscillator(2),
    Filter: {
      curve: plot('Filter response', [20, 20000], [FILTER_DB_MIN, FILTER_DB_MAX], 'log'),
      series: [response(peak, second), response(rest, line)],
      readout: `Cutoff ${fmtHz(rest)}  envelope peak ${fmtHz(peak)}`,
    },
    'Envelope 1': envelope(1),
    'Envelope 2': envelope(2),
    'Envelope 3': envelope(3),
    'LFO 1': lfo(1),
    'LFO 2': lfo(2),
    'Tracking Generator': {
      curve: plot('Tracking curve', [0, 1], [0, 1.05]),
      series: [{ points: trackingPoints([1, 2, 3, 4, 5].map((i) => get(`track_${i}`))), color: line }],
    },
  };
}
