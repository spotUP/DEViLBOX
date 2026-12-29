/**
 * lemusMs20Curves.ts - what the MS-20 knobs do, as plot lines. Every law is the lemus core's own
 * (lemus-wasm/upstream/machines/ms20/core): vco.cpp and vco.h (the pulse width wiper, the sawtooth swings, the
 * narrow pulse threshold, the ring modulator's exclusive-or), mg.cir (the WAVE FORM pot and the two outputs),
 * eg1.cir and eg2.cir (the capacitors and pots of the envelope segments), circuit.cpp (the pot taper).
 *
 * Inputs are the panel's own units: dials 0..10, switches as their index.
 * Not plotted, because the source holds no closed law for them: both filters' cutoff and peak (hpf.cir and lpf.cir
 * are solved as circuits; the only number is the trim point "500 Hz at CUTOFF 5, PEAK 10") and the Modulation
 * Generator's rate in Hz (a fitted track in mg.cir).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtMs } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

export interface LemusPlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const knob = (dial: number): number => clamp(dial / 10, 0, 1);
/** circuit.cpp: a "p2.25" pot as a rheostat, 0 ohm at 0 */
const taper = (dial: number): number => Math.pow(knob(dial), 2.25);

/* ------------------------------------------------------------ oscillators --- */

/** vco.cpp: the sawtooth after its buffer, volts peak to peak, centred on 0 (AC coupled) */
export const VCO1_SWING = (13.52 - 7.51) * 0.906;
export const VCO2_SWING = 6.8 * 0.906;
/** vco.cpp kNarrow: the comparator level of the narrow pulse */
const NARROW_VOLTS = (15 * 22) / 122;

/** vco.cpp pwWiper(): the volts the PULSE WIDTH pot puts against the sawtooth */
export function pulseWidthVolts(dial: number): number {
  const r11 = 1 / (1 / 100e3 + 1 / (1e6 + 1e3));
  const v56 = (15 * r11) / (300e3 + r11);
  const v57 = (v56 * 1e3) / (1e6 + 1e3);
  return v57 + knob(dial) * (v56 - v57);
}

/** The part of the cycle a sawtooth of `swing` volts stands above `volts`: 0.5 at 0 V, 0 above the peak */
const above = (volts: number, swing: number): number => clamp((swing / 2 - volts) / swing, 0, 1);

/** VCO 1 pulse: the part of the cycle the comparator is switched, 0..0.5. The pulse closes at the top of the dial. */
export const vco1PulseWidth = (dial: number): number => above(pulseWidthVolts(dial), VCO1_SWING);
/** VCO 2 narrow pulse (vco.h names 6.25 %) */
export const VCO2_NARROW_WIDTH = above(NARROW_VOLTS, VCO2_SWING);

/** The falling sawtooth of the core, -1..1 */
const saw = (phase: number): number => 1 - 2 * phase;
const pulse = (phase: number, width: number): number => (phase < width ? 1 : -1);

/**
 * One point of VCO 1, -1..1. The triangle is the rectified sawtooth (IC2B).
 * shortcut: the output level of each wave form is not read from the source, every shape is drawn at full height;
 * white noise has no cycle and gets no line.
 */
export function vco1Shape(phase: number, wave: number, width: number): number {
  if (wave === 0) return 2 * Math.abs(saw(phase)) - 1;
  if (wave === 1) return saw(phase);
  return pulse(phase, width);
}

/**
 * One point of VCO 2, -1..1. `phase1` is the phase of VCO 1 for the ring modulator: the exclusive-or of the VCO 1
 * pulse and the VCO 2 square.
 */
export function vco2Shape(phase: number, wave: number, phase1: number, width1: number): number {
  if (wave === 0) return saw(phase);
  if (wave === 1) return pulse(phase, 0.5);
  if (wave === 2) return pulse(phase, VCO2_NARROW_WIDTH);
  return pulse(phase1, width1) !== pulse(phase, 0.5) ? 1 : -1;
}

/* --------------------------------------------------- modulation generator --- */

/** mg.cir: the two outputs in volts */
export const MG_TRIANGLE_VOLTS = 5.6;
export const MG_RECTANGLE_VOLTS = 4.6;

/**
 * mg.cir VR26 (1M, linear): the pot splits the charge current between rise and fall. At 0 the rise is instant.
 * shortcut: the resistors at the ends of the pot are left out, so the shape reaches a pure sawtooth at both ends.
 */
export const mgRisePart = (dial: number): number => knob(dial);

export function mgTriangle(phase: number, rise: number): number {
  const level = phase < rise ? phase / rise : (1 - phase) / (1 - rise || 1);
  return MG_TRIANGLE_VOLTS * clamp(level, 0, 1);
}
/** The rectangle is high while the triangle falls */
export const mgRectangle = (phase: number, rise: number): number => (phase >= rise ? MG_RECTANGLE_VOLTS : 0);

/* -------------------------------------------------------------- envelopes --- */

/** eg1.cir: C38 3.3 uF through VR28 / VR29 (2M); the delay is VR27 (2M) + R194 3.3k into C39 6.8 uF. Seconds. */
export function envelope1Constants(delay: number, attack: number, release: number) {
  return {
    delay: (2e6 * taper(delay) + 3.3e3) * 6.8e-6,
    attack: 2e6 * taper(attack) * 3.3e-6,
    release: 2e6 * taper(release) * 3.3e-6,
  };
}

/** eg2.cir: the attack source is 8.87 V; the peak and the top of SUSTAIN are 5 V */
const EG2_SOURCE = 8.87, EG2_PEAK = 5;

/**
 * eg2.cir: C40 6.8 uF. Attack through VR33 (2M), decay through R178 1k + VR32 (1M) to the SUSTAIN level, release
 * through VR31R (1M) to ground; the hold is VR34 (2M) into C42 10 uF. Time constants in seconds, sustain 0..1.
 */
export function envelope2Constants(hold: number, attack: number, decay: number, sustain: number, release: number) {
  return {
    hold: 2e6 * taper(hold) * 10e-6,
    attack: 2e6 * taper(attack) * 6.8e-6,
    decay: (1e3 + 1e6 * taper(decay)) * 6.8e-6,
    sustain: knob(sustain) * (4.96 / EG2_PEAK),
    release: 1e6 * taper(release) * 6.8e-6,
  };
}

type Point = [number, number];
/** An RC segment from `from` toward `to` over `span` seconds, appended to `points` */
function rc(points: Point[], from: number, to: number, tau: number, span: number, stopAt?: number): number {
  const [t0] = points[points.length - 1];
  let last = from;
  for (const t of linspace(0, span, 40).slice(1)) {
    last = tau > 0 ? to + (from - to) * Math.exp(-t / tau) : to;
    if (stopAt !== undefined && last >= stopAt) { points.push([t0 + t, stopAt]); return stopAt; }
    points.push([t0 + t, last]);
  }
  return last;
}
const flat = (points: Point[], span: number): void => {
  const [t, y] = points[points.length - 1];
  points.push([t + span, y]);
};

/**
 * Envelope 1 as a level 0..1 over seconds: delay, attack, the key held, release.
 * shortcut: the trip level of the delay's Schmitt trigger is not read from the source; the delay is drawn one time
 * constant long and the readout names it a constant.
 */
export function envelope1Points(c: ReturnType<typeof envelope1Constants>): Point[] {
  const points: Point[] = [[0, 0]];
  flat(points, c.delay);
  rc(points, 0, 1, c.attack, Math.max(4 * c.attack, 0.01));
  flat(points, Math.max(0.2, points[points.length - 1][0] * 0.3));
  rc(points, 1, 0, c.release, Math.max(4 * c.release, 0.01));
  return points;
}

/**
 * Envelope 2 as a level 0..1 (1 = 5 V) over seconds: attack toward 8.87 V until the peak, decay to the sustain
 * level, the key held, the hold, release.
 * shortcut: the hold is drawn one time constant long, as the delay of Envelope 1 is.
 */
export function envelope2Points(c: ReturnType<typeof envelope2Constants>): Point[] {
  const points: Point[] = [[0, 0]];
  rc(points, 0, EG2_SOURCE / EG2_PEAK, c.attack, Math.max(4 * c.attack, 0.01), 1);
  rc(points, 1, c.sustain, c.decay, 4 * c.decay);
  flat(points, Math.max(0.2, points[points.length - 1][0] * 0.3));
  flat(points, c.hold);
  rc(points, c.sustain, 0, c.release, Math.max(4 * c.release, 0.01));
  return points;
}

/* ------------------------------------------------------------------ plots --- */

export type LemusMs20PlotSection = 'VCO 1' | 'VCO 2' | 'Modulation Generator' | 'Envelope 1' | 'Envelope 2';

const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number]): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale: 'linear', series: () => [] });

const PHASES = linspace(0, 2, 400);
const cycle = (phase: number): number => phase - Math.floor(phase);
const percent = (x: number): string => `${Math.round(x * 100)} %`;
/** The scale switches in feet: a shorter pipe sounds higher */
const VCO1_FEET = [32, 16, 8, 4], VCO2_FEET = [16, 8, 4, 2];

/** The plots of the MS-20, one per panel section the source gives a law for. `get` reads a table key in panel units. */
export function lemusMs20Plots(get: (key: string) => number, colors: readonly string[]): Record<LemusMs20PlotSection, LemusPlot> {
  const [line, second = line] = colors;
  const wave1 = Math.round(get('vco1_wave')), wave2 = Math.round(get('vco2_wave'));
  const width1 = vco1PulseWidth(get('vco1_pw'));
  // shortcut: the ring plot takes the octave ratio of the two scale switches only; VCO 2 PITCH is left out
  const ratio = (VCO1_FEET[Math.round(get('vco1_scale'))] ?? 8) / (VCO2_FEET[Math.round(get('vco2_scale'))] ?? 8);
  const rise = mgRisePart(get('mg_wave'));
  const e1 = envelope1Constants(get('eg1_delay'), get('eg1_attack'), get('eg1_release'));
  const e2 = envelope2Constants(get('eg2_hold'), get('eg2_attack'), get('eg2_decay'), get('eg2_sustain'), get('eg2_release'));
  const points1 = envelope1Points(e1), points2 = envelope2Points(e2);
  return {
    'VCO 1': {
      curve: curve('VCO 1 wave form', [0, 2], [-1.2, 1.2]),
      series: wave1 === 3 ? [] : [{ points: PHASES.map((p): Point => [p, vco1Shape(cycle(p), wave1, width1)]), color: line }],
      readout: wave1 === 3 ? 'White noise: no cycle to draw' : wave1 === 2 ? `Pulse width ${percent(width1)}` : `Sawtooth core ${VCO1_SWING.toFixed(2)} V peak to peak`,
    },
    'VCO 2': {
      curve: curve('VCO 2 wave form', [0, 2], [-1.2, 1.2]),
      series: [{
        points: PHASES.map((p): Point => [p, wave2 === 3 ? vco2Shape(cycle(p * ratio), 3, cycle(p), width1) : vco2Shape(cycle(p), wave2, 0, width1)]),
        color: line,
      }],
      readout: wave2 === 3 ? `Ring: VCO 2 at ${ratio} times VCO 1 by the scale switches`
        : wave2 === 2 ? `Pulse width ${(VCO2_NARROW_WIDTH * 100).toFixed(1)} %` : `Sawtooth core ${VCO2_SWING.toFixed(2)} V peak to peak`,
    },
    'Modulation Generator': {
      curve: curve('Modulation Generator wave form', [0, 2], [-0.4, 6]),
      series: [
        { points: PHASES.map((p): Point => [p, mgRectangle(cycle(p), rise)]), color: second },
        { points: PHASES.map((p): Point => [p, mgTriangle(cycle(p), rise)]), color: line },
      ],
      readout: `Rise ${percent(rise)} of the cycle, rectangle high ${percent(1 - rise)}`,
    },
    'Envelope 1': {
      curve: curve('Envelope 1', [0, points1[points1.length - 1][0]], [0, 1.05]),
      series: [{ points: points1, color: line, fill: true }],
      readout: `Time constants: delay ${fmtMs(e1.delay * 1000)}  attack ${fmtMs(e1.attack * 1000)}  release ${fmtMs(e1.release * 1000)}`,
    },
    'Envelope 2': {
      curve: curve('Envelope 2', [0, points2[points2.length - 1][0]], [0, 1.05]),
      series: [{ points: points2, color: line, fill: true }],
      readout: `Time constants: attack ${fmtMs(e2.attack * 1000)}  decay ${fmtMs(e2.decay * 1000)}  release ${fmtMs(e2.release * 1000)}  hold ${fmtMs(e2.hold * 1000)}  Sustain ${percent(e2.sustain)}`,
    },
  };
}
