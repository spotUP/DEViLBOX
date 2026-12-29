/**
 * curves.ts - what the Pro-One knobs do, as plot lines. Every law is the lemus core's own
 * (lemus-wasm/upstream/machines/proone/core): voice.cpp (the pots, the oscillator and LFO summers, the pulse width
 * and cutoff currents, the LFO generator), cem3310.cpp (the envelope's RC segments), cem3320.cpp (the filter's
 * pole frequency).
 *
 * Inputs are the panel's own units: dials 0..10, switches as their index.
 * Not modelled here: the filter's resonance loop (an amplifier with a tanh, cem3320.h). The peak is drawn from the
 * four-pole loop with its gain rising to the edge of oscillation at 5.5 on the dial, where cem3320.h:41 puts it.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from '@components/instruments/curves/CurveCanvas';
import { FILTER_DB_MAX, FILTER_DB_MIN, fmtHz, fmtMs, logFrequencies } from '@components/instruments/curves/commonCurveModels';
import { linspace } from '@components/instruments/curves/wasmSubtractiveModels';

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const KVT = 0.025852; // kT/q at 27 degrees C

/** voice.cpp knob(): a dial 0..10 as a turn 0..1 */
const knob = (dial: number): number => clamp(dial / 10, 0, 1);
/** voice.cpp pot(): the wiper of a 100k pot between two voltages, as a source voltage and resistance */
const pot = (top: number, bottom: number, x: number, r = 100e3) => ({ v: bottom + x * (top - bottom), r: r * x * (1 - x) });

/* ------------------------------------------------------------ oscillators --- */

/** voice.cpp width(): the pulse's high part of the cycle, 0..1 (kRpw 110k) */
export function pulseWidth(dial: number): number {
  const pw = pot(-5, 0, knob(dial));
  return clamp(clamp((-110e3 / 100e3) * ((100e3 * pw.v) / (100e3 + pw.r)), -1, 6) / 5, 0, 1);
}

/** voice.cpp U105-7: 0.625 of the 10 V sawtooth plus 0.375 of the pulse (+3.67 V high, -8.33 V low) */
export function oscillatorAVolts(phase: number, saw: boolean, pulse: boolean, width: number): number {
  return (saw ? 0.625 * 10 * phase : 0) + (pulse ? 0.375 * (phase < width ? 3.67 : -8.33) : 0);
}

/** voice.cpp summer (as restSIn has it): sawtooth 10 V through 100k, pulse 13 V through 200k, triangle 5 V inverted */
export function summerVolts(sawOn: boolean, saw: number, squareOn: boolean, square: number, triangleOn: boolean, triangle: number): number {
  const g = (sawOn ? 1 / 100e3 : 0) + (squareOn ? 1 / 200e3 : 0) + 1 / 33e3;
  const vp = ((sawOn ? saw / 100e3 : 0) + (squareOn ? square / 200e3 : 0)) / g;
  const t = triangleOn ? 1 : 0;
  return vp * (2 + 1.1786 * t) - t * (triangle - 2.679);
}

/** One cycle of oscillator B or the LFO, the three shapes as their switches sum them */
function summerCycle(phase: number, saw: boolean, triangle: boolean, square: boolean, width: number): number {
  const tri = phase < 0.5 ? 2 * phase : 2 - 2 * phase;
  return summerVolts(saw, 10 * phase, square, 13 * (phase < width ? 1 : 0), triangle, 5 * tri);
}

/* -------------------------------------------------------------------- LFO --- */

/** voice.cpp: the LFO rate in Hz (Expo3340 1.8k, 5.1k, 30k, 0.83 x 15 V / 2.2M, 10 nF, delay 1.1 us) */
export function lfoHz(dial: number): number {
  const f = pot(15, 0, knob(dial));
  const ic = f.v / (200e3 + f.r) + 15 / 820e3;
  const k = (1.8e3 * 0.572) / (5.1e3 * KVT);
  const ideal = ((0.83 * 15) / 2.2e6 / (10 * 10e-9)) * Math.exp(Math.min(-k * (1 - (Math.max(ic, 0) * 30e3) / 3), 12));
  return ideal / (1 + 1.1e-6 * ideal);
}

/* -------------------------------------------------------------- envelopes --- */

/** cem3310.cpp tau(): 24k x 0.039 uF, sped by the control voltage */
const envelopeTau = (controlVolts: number): number => 24e3 * 0.039e-6 * Math.exp(clamp(-controlVolts / KVT, -30, 40));

export interface EnvelopeTimes { attack: number; decayTau: number; sustain: number; releaseTau: number }

/** voice.cpp 354-357: attack and release -0.2632 V a turn, decay -0.2381 V, sustain 0..5 V. Attack runs toward 7 V and ends at 5 V. */
export function envelopeTimes(attack: number, decay: number, sustain: number, release: number): EnvelopeTimes {
  return {
    attack: envelopeTau(-0.2632 * knob(attack)) * Math.log(7 / 2),
    decayTau: envelopeTau(-0.2381 * knob(decay)),
    sustain: knob(sustain),
    releaseTau: envelopeTau(-0.2632 * knob(release)),
  };
}

/** The envelope 0..1 over seconds: attack, four decay time constants, a held part, four release time constants. */
export function envelopePoints(t: EnvelopeTimes): Array<[number, number]> {
  const tau = t.attack / Math.log(7 / 2);
  const decay = 4 * t.decayTau, release = 4 * t.releaseTau;
  const hold = 0.15 * (t.attack + decay + release);
  const end = t.sustain + (1 - t.sustain) * Math.exp(-4);
  return [
    ...linspace(0, t.attack, 24).map((s): [number, number] => [s, Math.min(1, (7 / 5) * (1 - Math.exp(-s / tau)))]),
    ...linspace(0, decay, 32).map((s): [number, number] => [t.attack + s, t.sustain + (1 - t.sustain) * Math.exp(-s / t.decayTau)]),
    [t.attack + decay + hold, end],
    ...linspace(0, release, 32).map((s): [number, number] => [t.attack + decay + hold + s, end * Math.exp(-s / t.releaseTau)]),
  ];
}

/* ----------------------------------------------------------------- filter --- */

/** voice.cpp 452-463 + cem3320.cpp poleHz: the pole frequency for the cutoff dial, with the envelope at `envelopeVolts` through its amount pot. No key and no modulation current. */
export function filterPoleHz(cutoff: number, envelopeAmount = 0, envelopeVolts = 0): number {
  const co = pot(15, 0, knob(cutoff));
  const en = pot(envelopeVolts, 0, knob(envelopeAmount));
  const iCut = co.v / (100e3 + co.r) + en.v / (47e3 + en.r) - 15 / 200e3;
  const v12 = clamp(-2e3 * iCut, -13.5, 13.5);
  const g = 0.9 * Math.exp(clamp(-v12 / KVT, -60, 20));
  const cell = g / Math.pow(1 + Math.pow(g / 3.0, 4), 0.25);
  return cell / (2 * Math.PI * ((100e3 * 1e6) / (100e3 + 1e6)) * 150e-12);
}

/** Four equal poles in a loop of gain k: |1 / ((1 + jx)^4 + k)| in dB, against the level with no resonance. */
export function ladderDb(hz: number, poleHz: number, resonance: number): number {
  const k = 3.9 * clamp(resonance / 5.5, 0, 1);
  const x = hz / poleHz;
  // (1 + jx)^4 = (1 - 6x^2 + x^4) + j(4x - 4x^3)
  const re = 1 - 6 * x * x + x ** 4 + k, im = 4 * x - 4 * x ** 3;
  return clamp(-10 * Math.log10(re * re + im * im), FILTER_DB_MIN, FILTER_DB_MAX);
}

/* ------------------------------------------------------------------ plots --- */

export type ProOnePlotSection = 'Oscillator A' | 'Oscillator B' | 'Filter' | 'Filter Envelope' | 'Amplifier Envelope' | 'LFO';

export interface ProOnePlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number],
  xScale: 'linear' | 'log' = 'linear'): ResolvedCurve => ({ label, xDomain, yDomain, height: 72, xScale, series: () => [] });

const PHASES = linspace(0, 2, 400);
const cycle = (phase: number): number => phase - Math.floor(phase);
const percent = (x: number): string => `${Math.round(x * 100)} %`;

/** The plots of the Pro-One, one per panel section that shapes the sound. `get` reads a table key in panel units. */
export function proOnePlots(get: (key: string) => number, colors: readonly string[]): Record<ProOnePlotSection, ProOnePlot> {
  const [line, second = line] = colors;
  const on = (key: string): boolean => get(key) > 0.5;
  const widthA = pulseWidth(get('osca_pw')), widthB = pulseWidth(get('oscb_pw'));
  const envelope = (prefix: 'filt' | 'amp', label: string): ProOnePlot => {
    const t = envelopeTimes(get(`${prefix}_a`), get(`${prefix}_d`), get(`${prefix}_s`), get(`${prefix}_r`));
    const points = envelopePoints(t);
    return {
      curve: curve(label, [0, points[points.length - 1][0]], [0, 1.05]),
      series: [{ points, color: line, fill: true }],
      readout: `Attack ${fmtMs(t.attack * 1000)}  Decay ${fmtMs(t.decayTau * 1000)}  Sustain ${percent(t.sustain)}  Release ${fmtMs(t.releaseTau * 1000)}`,
    };
  };
  const rest = filterPoleHz(get('cutoff'));
  const peak = filterPoleHz(get('cutoff'), get('filt_env'), 5);
  const response = (pole: number, color: string): CurveSeries => ({ points: logFrequencies(160).map((hz): [number, number] => [hz, ladderDb(hz, pole, get('resonance'))]), color });
  const rate = lfoHz(get('lfo_freq'));
  return {
    'Oscillator A': {
      curve: curve('Oscillator A waveform', [0, 2], [-4, 8]),
      series: [{ points: PHASES.map((p): [number, number] => [p, oscillatorAVolts(cycle(p), on('osca_saw'), on('osca_pulse'), widthA)]), color: line }],
      readout: `Pulse width ${percent(widthA)}`,
    },
    'Oscillator B': {
      curve: curve('Oscillator B waveform', [0, 2], [-4, 14]),
      series: [{ points: PHASES.map((p): [number, number] => [p, summerCycle(cycle(p), on('oscb_saw'), on('oscb_tri'), on('oscb_pulse'), widthB)]), color: line }],
      readout: `Pulse width ${percent(widthB)}`,
    },
    Filter: {
      curve: curve('Filter response', [20, 20000], [FILTER_DB_MIN, FILTER_DB_MAX], 'log'),
      series: [response(peak, second), response(rest, line)],
      readout: `Cutoff ${fmtHz(rest)}  envelope peak ${fmtHz(peak)}`,
    },
    'Filter Envelope': envelope('filt', 'Filter envelope'),
    'Amplifier Envelope': envelope('amp', 'Amplifier envelope'),
    LFO: {
      curve: curve('LFO waveform', [0, 2], [-4, 14]),
      series: [{ points: PHASES.map((p): [number, number] => [p, summerCycle(cycle(p), on('lfo_saw'), on('lfo_tri'), on('lfo_square'), 0.5)]), color: line }],
      readout: rate < 10 ? `${rate.toFixed(2)} Hz` : `${rate.toFixed(1)} Hz`,
    },
  };
}
