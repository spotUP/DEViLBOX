/**
 * atek303Curves.ts - one or two plots per ATEK303 section. Every law is taken from atek303-wasm/upstream/atek_voice.c
 * (cutoff knob, env_mod_scaler, decay_tau, accent, slide, OTA and output saturation, oscillator shapes) and
 * atek303-wasm/upstream/fx.c (drive clippers and gain, chorus / flanger delay line, ping-pong delay, plate reverb),
 * by Javier (Animatek), GPL-3.0-or-later. Config values are the raw param units of atek303Params.ts.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';
import { ATEK303_OSCILLATORS } from '@/engine/atek303/atek303Params';

export type Atek303Group = 'voice' | 'envelope' | 'analog' | 'drive' | 'modulation' | 'delay' | 'reverb';
export interface Atek303Plot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear', height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale, series: () => [] });

const DECAY_T_OVER_TAU = 2.302585093;
const PULSE_WIDTH = [0.44, 0.47, 0.5, 0.53, 0.56];
const FILTER_DRIVE = [1, 2, 4];
const SLIDE_TAU_MS = [60, 120, 220];
const OTA = [0, 0.6, 0.3];
const SATS = [0, 7, 4.5];
const DLY_STEPS = [1, 4 / 3, 2, 3, 4, 6];
/** fx.c sixteenth: the fixed 0.12 s step (no BPM sync in this port) */
const SIXTEENTH = 0.12;
/** Dattorro's tank at 29761 Hz: half the loop (672 + 4453 + 1800 + 3720 samples) between two decay multiplies */
const REVERB_HALF_LOOP_S = (672 + 4453 + 1800 + 3720) / 29761;

const at = <T,>(table: readonly T[], i: number): T => table[Math.max(0, Math.min(table.length - 1, Math.round(i)))];

/** Cutoff knob 0..1 to Hz: 314 * (2394 / 314)^k (atek_voice.c, Open303's range) */
export const cutoffHz = (k: number): number => 313.8152786059267 * (2394.411986817546 / 313.8152786059267) ** k;
/** A4 in Hz: 400 + 80 * tuning */
export const tuningHz = (k: number): number => 400 + 80 * k;
/** decay_tau: T 200 ms .. 2.5 s as a time constant in ms */
export const decayTauMs = (k: number): number => (200 / DECAY_T_OVER_TAU) * (2500 / 200) ** k;

/**
 * Filter magnitude in dB. shortcut: drawn as the linear analog 4-pole equivalent (k = 4 res, self-oscillating at res 1
 * like the diode ladder at k_scale ~17) times FILTER_DRIVE; the diode clipping is not drawn, upgrade if a plot of the
 * driven ladder is wanted.
 */
export function ladderDb(hz: number, cutoff: number, res: number, drive = 1): number {
  const x = hz / cutoff;
  const d = 1 / (1 + x * x);
  const g: [number, number] = [d, -x * d];
  const mul = (a: [number, number], b: [number, number]): [number, number] => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const g4 = mul(mul(g, g), mul(g, g));
  const k = Math.min(3.98, 4 * res);
  const den: [number, number] = [1 + k * g4[0], k * g4[1]];
  return 20 * Math.log10((drive * (1 + k) * Math.hypot(...g4)) / Math.hypot(...den));
}

/** The recipe's base shape (OSC_LIST wave 0 saw / 1 square); the layers are not drawn. Output negated like osc_sample */
export function oscSample(phase: number, wave: number, pwIdx: number): number {
  const p = phase - Math.floor(phase);
  const square = String(at(ATEK303_OSCILLATORS, wave)).startsWith('Square');
  return square ? -(p < at(PULSE_WIDTH, pwIdx) ? 1 : -1) : -(2 * p - 1);
}

/**
 * Cutoff in Hz at t (s): cutoff * 2^(env_scaler (main - env_offset) + accent_gain rc2) with env_mod_scaler's measured
 * mapping, main = exp(-t / tau), rc2 = main through the 15 ms smoother; accent decays with tau 200 ms / ln 10.
 * accent_gain = accent knob (ACCENT_DEPTH's running accent amount taken as 0).
 */
export function envCutoffHz(t: number, cut: number, envMod: number, decay: number, accent: number, accented: boolean): number {
  const c0 = 313.8152786059267, c1 = 2394.411986817546;
  const fc = cutoffHz(cut), e = envMod ** 3;
  const c = Math.log(fc / c0) / Math.log(c1 / c0);
  const scaler = (1 - c) * (3.773996325111173 * e + 0.736965594166206) + c * (4.194548788411135 * e + 0.864344900642434);
  const offset = 0.048292930943553 * c + 0.294391201442418;
  const tau = (accented ? 200 / DECAY_T_OVER_TAU : decayTauMs(decay)) / 1000;
  const main = Math.exp(-t / tau);
  const rc2 = accented ? (tau / (tau - 0.015)) * (Math.exp(-t / tau) - Math.exp(-t / 0.015)) : 0;
  return fc * 2 ** (scaler * (main - offset) + (accented ? accent : 0) * rc2);
}

/** Slide: pitch moves 1 - exp(-t / tau) of the way, tau = SLIDE_TAU[idx] ms */
export const slideProgress = (t: number, idx: number): number => 1 - Math.exp(-t / (at(SLIDE_TAU_MS, idx) / 1000));

/** OTA / output saturation: h * tanh(s / h), linear when the option is None */
export const saturate = (s: number, h: number): number => (h > 0 ? h * Math.tanh(s / h) : s);

/** Static drive transfer (ADAA and the tone filters left out): gain 1 + {12, 60, 120} d^2, soft / hard clip with bias, times level */
export function driveTransfer(x: number, type: number, drive: number, level: number): number {
  const t = Math.round(type);
  if (t <= 0) return x;
  const g = 1 + (t === 3 ? 120 : t === 2 ? 60 : 12) * drive * drive;
  const soft = (v: number) => v / Math.sqrt(1 + v * v), hard = (v: number) => Math.max(-1, Math.min(1, v));
  const y = t === 3 ? hard(g * x + 0.25) - hard(0.25) : t === 2 ? hard(g * x) : soft(g * x + 0.12) - soft(0.12);
  return y * 1.2 * level * level;
}

/** Modulation delay in ms at t: base + depth (0.5 + 0.5 sin), base 7 ms chorus / 0.6 ms flanger, depth 4 ms; rate 0.05 * 2^(7 r) Hz */
export const modRateHz = (r: number): number => 0.05 * 2 ** (7 * r);
export const modDelayMs = (t: number, type: number, rate: number, depth: number): number =>
  (Math.round(type) ? 0.6 : 7) + 4 * depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * modRateHz(rate) * t));

/** Delay time in s: DLY_STEPS sixteenths */
export const delaySeconds = (idx: number): number => at(DLY_STEPS, idx) * SIXTEENTH;
/** Reverb level at t (s), mix 1 drawn (the mix is in the readout): silent until the pre-delay (up to 50 ms), then decay (0.25 + 0.65 d) per half tank loop */
export function reverbLevel(t: number, decay: number, pre: number, mix: number): number {
  const p = pre * 0.05;
  return t < p ? 0 : mix * (0.25 + 0.65 * decay) ** ((t - p) / REVERB_HALF_LOOP_S);
}

export function atek303Plots(get: (key: string) => number, colors: string[]): Record<Atek303Group, Atek303Plot[]> {
  const [a, b] = [colors[0] ?? '', colors[1] ?? colors[0] ?? ''];
  const cut = get('cutoff'), res = get('resonance'), envMod = get('envMod'), decay = get('decay'), acc = get('accent');
  const fc = cutoffHz(cut);
  const freqs = logFrequencies(96, 20, 20000);
  const times = linspace(0, 1.5, 96);
  const phases = linspace(0, 2, 192);
  const xs = linspace(-1, 1, 96);
  const ds = delaySeconds(get('delayTime')), fb = 0.95 * get('delayFeedback'), dmix = get('delayMix');
  const taps: [number, number][] = [];
  for (let n = 1; n * ds <= 2; n++) taps.push([n * ds, 0], [n * ds, fb ** (n - 1) * (n % 2 ? 1 : -1)], [n * ds, 0]);
  return {
    voice: [
      { curve: curve('Filter', [20, 20000], [-48, 30], 'log'),
        series: [{ points: freqs.map((f) => [f, Math.max(-48, ladderDb(f, fc, res, at(FILTER_DRIVE, get('filterDrive'))))]), color: a, fill: true }],
        readout: `${fmtHz(fc)} / Resonance ${Math.round(res * 100)}%` },
      { curve: curve('Oscillator', [0, 2], [-1.4, 1.4]),
        series: [{ points: phases.map((p) => [p, oscSample(p, get('wave'), get('pulseWidth'))]), color: a }],
        readout: `${at(ATEK303_OSCILLATORS, get('wave'))} / A4 ${tuningHz(get('tuning')).toFixed(0)} Hz` },
    ],
    envelope: [
      { curve: curve('Filter Envelope', [0, 1.5], [20, 20000]),
        series: [
          { points: times.map((t) => [t, Math.min(20000, envCutoffHz(t, cut, envMod, decay, acc, false))]), color: a },
          { points: times.map((t) => [t, Math.min(20000, envCutoffHz(t, cut, envMod, decay, acc, true))]), color: b },
        ],
        readout: `Decay ${fmtMs(decayTauMs(decay) * DECAY_T_OVER_TAU)} / Accent ${Math.round(acc * 100)}%` },
      { curve: curve('Slide', [0, 0.6], [0, 1]),
        series: [{ points: linspace(0, 0.6, 64).map((t) => [t, slideProgress(t, get('slideTime'))]), color: a }],
        readout: `Tau ${fmtMs(at(SLIDE_TAU_MS, get('slideTime')))}` },
    ],
    analog: [
      { curve: curve('OTA Saturation', [-1.5, 1.5], [-1.5, 1.5]),
        series: [{ points: linspace(-1.5, 1.5, 96).map((s) => [s, saturate(s, at(OTA, get('otaSaturation')))]), color: a }],
        readout: at(OTA, get('otaSaturation')) ? `Headroom ${at(OTA, get('otaSaturation'))}` : 'Linear' },
      { curve: curve('Output Saturation', [-15, 15], [-15, 15]),
        series: [{ points: linspace(-15, 15, 96).map((s) => [s, saturate(s, at(SATS, get('outputSaturation')))]), color: b }],
        readout: at(SATS, get('outputSaturation')) ? `Ceiling ${at(SATS, get('outputSaturation'))} V` : 'Linear' },
    ],
    drive: [
      { curve: curve('Drive', [-1, 1], [-1.5, 1.5]),
        series: [{ points: xs.map((x) => [x, driveTransfer(x, get('driveType'), get('drive'), get('driveLevel'))]), color: a }],
        readout: Math.round(get('driveType')) ? `Gain ${(1 + [0, 12, 60, 120][Math.round(get('driveType'))] * get('drive') ** 2).toFixed(1)}` : 'Off' },
    ],
    modulation: [
      { curve: curve('Modulation Delay', [0, 2], [0, 12]),
        series: [{ points: linspace(0, 2, 128).map((t) => [t, modDelayMs(t, get('modType'), get('modRate'), get('modDepth'))]), color: a }],
        readout: `${modRateHz(get('modRate')).toFixed(2)} Hz / Mix ${Math.round(get('modMix') * 100)}%` },
    ],
    delay: [
      { curve: curve('Echoes', [0, 2], [-1, 1]),
        series: [{ points: [[0, 0], ...taps], color: a }],
        readout: `${fmtMs(ds * 1000)} / Feedback ${Math.round(fb * 100)}% / Mix ${Math.round(dmix * 100)}%` },
    ],
    reverb: [
      { curve: curve('Reverb Decay', [0, 4], [0, 1]),
        series: [{ points: linspace(0, 4, 128).map((t) => [t, reverbLevel(t, get('reverbDecay'), get('reverbPreDelay'), 1)]), color: a, fill: true }],
        readout: `Pre-Delay ${fmtMs(get('reverbPreDelay') * 50)} / Mix ${Math.round(get('reverbMix') * 100)}%` },
    ],
  };
}
