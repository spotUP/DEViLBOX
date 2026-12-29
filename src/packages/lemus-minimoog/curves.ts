/**
 * curves.ts - what the Minimoog knobs do, as plot lines, from the lemus core's own circuit
 * (lemus-wasm/upstream/machines/minimoog/core/netlists/contour.cir: the pots P12, P15, P18, P13, P16, P19 with their taper,
 * the 10 uF capacitors C5 and C2, the sustain dividers) and the figures upstream measured on it (docs/circuit/contour.md,
 * section 12; docs/model.md, "Oscillators").
 *
 * Inputs are the panel's own units: dials 0..10, switches as their index.
 * Not plotted, because the source holds no closed law for them: the filter's cutoff and emphasis (filter.cir is solved as
 * a circuit).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from '@components/instruments/curves/CurveCanvas';
import { fmtMs } from '@components/instruments/curves/commonCurveModels';
import { linspace } from '@components/instruments/curves/wasmSubtractiveModels';
import type { LemusSectionPlot } from '../lemus-shared/LemusEditor';

const knob = (dial: number): number => Math.min(1, Math.max(0, dial / 10));

/** The 1 Mohm TIME pots, "j0.098/0.61/0.068": 0 ohm up to 0.098 of the turn, 6.8 % at 0.61, then straight to the end */
export function timePotOhms(dial: number): number {
  const x = knob(dial);
  if (x <= 0.098) return 0;
  return 1e6 * (x <= 0.61 ? (0.068 * (x - 0.098)) / (0.61 - 0.098) : 0.068 + (0.932 * (x - 0.61)) / (1 - 0.61));
}

const CAPACITOR = 10e-6;
/**
 * The two contours. `toPeak`: time constants from rest to the peak (1.125 s and 1.739 s at 150k with R7's 100 ohm);
 * `peak`: the output there; `sustain`: the divider from the wiper to ground and to -10 V, and what the followers add.
 */
const CONTOURS = {
  f: { toPeak: 1.125 / 1.501, peak: 4.54, series: 4.7e3, ground: 3e3, negative: 150e3, lift: 0.16 },
  l: { toPeak: 1.739 / 1.501, peak: 5.335, series: 4.7e3, ground: 4.7e3, negative: Infinity, lift: -0.4 },
} as const;

export interface ContourTimes { attack: number; toPeak: number; decayTau: number; sustain: number }

export function contourTimes(which: 'f' | 'l', attack: number, decay: number, sustain: number): ContourTimes {
  const c = CONTOURS[which], x = knob(sustain);
  const source = 5e3 * x * (1 - x) + c.series;
  const base = ((10 * x) / source - 10 / c.negative) / (1 / source + 1 / c.ground + 1 / c.negative);
  return {
    attack: (timePotOhms(attack) + 100) * CAPACITOR * c.toPeak,
    toPeak: c.toPeak,
    // At 0 the transistors' own resistance is left: 0.85 ms measured
    decayTau: Math.max(0.85e-3, timePotOhms(decay) * CAPACITOR),
    sustain: Math.min(1, Math.max(0, (base + c.lift) / c.peak)),
  };
}

/** The contour 0..1 over seconds: attack, four decay time constants, a held part, then the release (DECAY switch on: as the decay; off: a 45 ms dump). */
export function contourPoints(t: ContourTimes, decayOn: boolean): Array<[number, number]> {
  const decay = 4 * t.decayTau, releaseTau = decayOn ? t.decayTau : 0.02;
  const hold = 0.15 * (t.attack + decay + 4 * releaseTau);
  const top = 1 - Math.exp(-t.toPeak), end = t.sustain + (1 - t.sustain) * Math.exp(-4);
  return [
    ...linspace(0, t.attack, 24).map((s): [number, number] => [s, (1 - Math.exp((-s / t.attack) * t.toPeak)) / top]),
    ...linspace(0, decay, 32).map((s): [number, number] => [t.attack + s, t.sustain + (1 - t.sustain) * Math.exp(-s / t.decayTau)]),
    ...linspace(0, 4 * releaseTau, 32).map((s): [number, number] => [t.attack + decay + hold + s, end * Math.exp(-s / releaseTau)]),
  ];
}

/** core/vco.h: the core's voltage falls from 3.879 V to -4.125 V, and a rectangle is high until it passes its threshold (rectFall) */
const highPart = (threshold: number): number => (3.879 - threshold) / (3.879 + 4.125);
export const SQUARE = highPart(0.002), WIDE = highPart(1.457), NARROW = highPart(2.398);

/**
 * One point of an oscillator, -1..1, by the WAVEFORM switch. The core's capacitor discharges from its top, so the sawtooth
 * falls; the shark tooth is the junction of 47k from the sawtooth and 10k from the triangle; oscillator 3 has the sawtooth
 * turned over instead.
 * shortcut: every shape is drawn at full height; the levels of the outputs differ on the unit.
 */
export function waveform(phase: number, wave: number, third: boolean): number {
  const p = phase - Math.floor(phase);
  const saw = 1 - 2 * p, triangle = p < 0.5 ? 1 - 4 * p : 4 * p - 3;
  switch (wave) {
    case 0: return triangle;
    case 1: return third ? -saw : (10 * saw + 47 * triangle) / 57;
    case 2: return saw;
    default: return p < WIDTHS[wave - 3] ? 1 : -1;
  }
}

const WIDTHS = [SQUARE, WIDE, NARROW];
const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number]): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale: 'linear', series: () => [] });
const PHASES = linspace(0, 2, 400);
const percent = (x: number): string => `${Math.round(x * 100)} %`;

export type MinimoogPlotSection = 'Oscillator 1' | 'Oscillator 2' | 'Oscillator 3' | 'Filter Contour' | 'Loudness Contour';

/** The plots of the Minimoog, by panel section. `get` reads a table key in panel units. */
export function minimoogPlots(get: (key: string) => number, colors: readonly string[]): Record<MinimoogPlotSection, LemusSectionPlot> {
  const line = colors[0];
  const oscillator = (n: 1 | 2 | 3): LemusSectionPlot => {
    const wave = get(`wave${n}`);
    const series: CurveSeries[] = [{ points: PHASES.map((p): [number, number] => [p, waveform(p, wave, n === 3)]), color: line }];
    return { curve: curve(`Oscillator ${n} waveform`, [0, 2], [-1.1, 1.1]), series, readout: wave > 2 ? `Pulse width ${percent(WIDTHS[wave - 3])}` : undefined };
  };
  const contour = (which: 'f' | 'l', label: string): LemusSectionPlot => {
    const t = contourTimes(which, get(`${which}_attack`), get(`${which}_decay`), get(`${which}_sustain`));
    const points = contourPoints(t, get('decay') > 0.5);
    return {
      curve: curve(label, [0, points[points.length - 1][0]], [0, 1.05]),
      series: [{ points, color: line, fill: true }],
      readout: `Attack ${fmtMs(t.attack * 1000)}  Decay ${fmtMs(t.decayTau * 1000)}  Sustain ${percent(t.sustain)}`,
    };
  };
  return {
    'Oscillator 1': oscillator(1), 'Oscillator 2': oscillator(2), 'Oscillator 3': oscillator(3),
    'Filter Contour': contour('f', 'Filter contour'), 'Loudness Contour': contour('l', 'Loudness contour'),
  };
}
