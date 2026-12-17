/**
 * elementsCurves.ts - what the Elements knobs do, as plot lines. Every law is upstream's own
 * (elements-wasm/upstream/elements, Mutable Instruments Elements by Emilie Gillet, MIT):
 * - dsp/voice.cc Process: Contour picks the envelope. Below 0.4: attack = c * 0.75 + 0.15, decay = release =
 *   attack * 1.8, sustain 0. 0.4 to 0.6: attack 0.45, decay = release = 0.81, sustain (c - 0.4) * 5.
 *   Above 0.6: attack = (1 - c) * 0.75 + 0.15, decay = release = attack * 1.8, sustain 1.
 * - dsp/multistage_envelope.h set_adsr + Process: quartic attack, exponential decay and release; one step per
 *   16-sample block at 32 kHz, phase += lut_env_increments[time].
 * - resources.cc tables, as closed forms (the test reads the tables and checks each form):
 *   lut_env_increments, lut_env_quartic, lut_env_expo, lut_4_decades, lut_stiffness.
 * - dsp/resonator.cc ComputeFilters: the partial frequencies and Q of the modal bank from Geometry, Brightness
 *   and Damping (52 modes, voice.cc set_resolution).
 * - elements-wasm/src/elements_synth.cc: the jack oscillator is a triangle at 0.05 Hz * 2^(rate * 10).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ElementsConfig } from '@/engine/elements/ElementsSynth';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, lfoPoints } from './commonCurveModels';

const SAMPLE_RATE = 32000;
const BLOCK_SECONDS = 16 / SAMPLE_RATE;
const MODES = 52;
const REFERENCE_HZ = 440;
const HOLD_SECONDS = 0.5;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** lut_env_increments: phase step per block for an envelope time 0..1 (0 = one block, 1 = 8 s). */
export const envIncrement = (time: number): number => (1 + (6.25e-5 ** -0.175 - 1) * time) ** (-1 / 0.175);
/** lut_env_quartic: the attack shape. */
export const envQuartic = (x: number): number => x ** 3.32;
/** lut_env_expo: the decay and release shape. */
export const envExpo = (x: number): number => (1 - Math.exp(-4 * x)) / (1 - Math.exp(-4));
/** lut_4_decades: 1 to 10000 over 0..1. */
export const fourDecades = (x: number): number => 10 ** (4 * x);
/** lut_stiffness: partial stretch per mode for Geometry 0..1 (entry 255 of the table is forced to 2). */
export function stiffnessOf(geometry: number): number {
  const g = clamp01(geometry);
  if (g * 256 >= 255) return 2;
  if (g < 0.25) return -(0.25 - g) * 0.25;
  if (g < 0.3) return 0;
  if (g < 0.9) return 0.01 * 10 ** (((g - 0.3) / 0.6) * 2.005) - 0.01;
  const x = ((g - 0.9) / 0.1) ** 2;
  return 1.5 - Math.cos(Math.PI * x) / 2;
}

export interface ElementsEnvelope { attack: number; decay: number; sustain: number; release: number }

/** voice.cc: Contour to the envelope's times (0..1, table units) and sustain level. */
export function elementsEnvelope(contour: number): ElementsEnvelope {
  const c = clamp01(contour);
  if (c >= 0.4 && c < 0.6) return { attack: 0.45, decay: 0.81, sustain: (c - 0.4) * 5, release: 0.81 };
  const attack = (c < 0.4 ? c : 1 - c) * 0.75 + 0.15;
  return { attack, decay: attack * 1.8, sustain: c < 0.4 ? 0 : 1, release: attack * 1.8 };
}

/** Seconds a segment of table time `time` lasts. */
export const envSeconds = (time: number): number => BLOCK_SECONDS / envIncrement(Math.min(1, time));

/** The envelope of a note held HOLD_SECONDS past the decay (only when it sustains), as [seconds, level]. */
export function elementsEnvelopePoints(contour: number, count = 48): Array<[number, number]> {
  const e = elementsEnvelope(contour);
  const pts: Array<[number, number]> = [];
  let t0 = 0;
  const segment = (seconds: number, from: number, to: number, shape: (x: number) => number) => {
    for (let i = 0; i <= count; i++) pts.push([t0 + (seconds * i) / count, from + (to - from) * shape(i / count)]);
    t0 += seconds;
  };
  segment(envSeconds(e.attack), 0, 1, envQuartic);
  segment(envSeconds(e.decay), 1, e.sustain, envExpo);
  if (e.sustain > 0) {
    segment(HOLD_SECONDS, e.sustain, e.sustain, (x) => x);
    segment(envSeconds(e.release), e.sustain, 0, envExpo);
  }
  return pts;
}

export interface ElementsMode { hz: number; q: number }

/** resonator.cc ComputeFilters: the modes that sound (below 0.49 of the sample rate) for a note at `hz`. */
export function elementsModes(config: Pick<ElementsConfig, 'geometry' | 'brightness' | 'damping'>, hz = REFERENCE_HZ): ElementsMode[] {
  const geometry = clamp01(config.geometry);
  const frequency = hz / SAMPLE_RATE;
  let stiffness = stiffnessOf(geometry);
  let harmonic = frequency;
  let stretch = 1;
  let q = 500 * fourDecades(clamp01(config.damping) * 0.8);
  const brightness = clamp01(config.brightness) * (1 - 0.2 * (1 - geometry) ** 8);
  let qLoss = brightness * (2 - brightness) * 0.85 + 0.15;
  const qLossDampingRate = geometry * (2 - geometry) * 0.1;
  const modes: ElementsMode[] = [];
  for (let i = 0; i < MODES; i++) {
    const partial = harmonic * stretch;
    if (partial < 0.49) modes.push({ hz: partial * SAMPLE_RATE, q: 1 + partial * q });
    stretch += stiffness;
    stiffness *= stiffness < 0 ? 0.93 : 0.98;
    qLoss += qLossDampingRate * (1 - qLoss);
    harmonic += frequency;
    q *= qLoss;
  }
  return modes;
}

export interface ElementsPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }
export interface ElementsPlots { contour: ElementsPlot; modes: ElementsPlot; oscillator: ElementsPlot }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear'): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale, series: () => [] });

/** One plot per section that has a shape to show: Exciter (Contour), Resonator (modal bank), jack oscillator. */
export function elementsPlots(config: ElementsConfig, colors: readonly string[]): ElementsPlots {
  const c = (i: number) => colors[i % colors.length];

  const env = elementsEnvelopePoints(config.contour);
  const e = elementsEnvelope(config.contour);
  const contour: ElementsPlot = {
    curve: curve('Contour Envelope', [0, env[env.length - 1][0]], [0, 1.05]),
    series: [{ points: env, color: c(0), fill: true }],
    readout: `attack ${fmtMs(envSeconds(e.attack) * 1000)}  sustain ${Math.round(e.sustain * 100)}%`,
  };

  const modal = Math.round(config.model) === 0;
  const list = modal ? elementsModes(config) : [];
  const stems: Array<[number, number]> = [];
  for (const m of list) { const y = Math.log10(m.q); stems.push([m.hz, 0], [m.hz, y], [m.hz, 0]); }
  const modes: ElementsPlot = {
    curve: curve('Modal Partials at A4 (height: resonance)', [200, SAMPLE_RATE / 2], [0, 6], 'log'),
    series: [{ points: stems, color: c(1) }],
    readout: modal
      ? `${list.length} partials  second at ${list.length > 1 ? fmtHz(list[1].hz) : '-'}`
      : 'String models have no modal bank',
  };

  const rateHz = 0.05 * 2 ** (clamp01(config.lfoRate) * 10);
  const depth = clamp01(config.modulationDepth);
  // Slow rates show one cycle, fast ones a tenth of a second.
  const windowSec = Math.max(0.1, 1 / rateHz);
  const oscillator: ElementsPlot = {
    curve: curve('Jack Oscillator', [0, windowSec], [-1.05, 1.05]),
    series: [{ points: lfoPoints('triangle', rateHz, depth, windowSec), color: c(0) }],
    readout: `${rateHz < 10 ? rateHz.toFixed(2) : Math.round(rateHz)} Hz  depth ${Math.round(depth * 100)}%`,
  };
  return { contour, modes, oscillator };
}
