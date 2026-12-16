/**
 * miniTone303Curves.ts - one plot per Mini-Tone TB-303 section. Every law is taken from
 * minitone303-wasm/upstream/eng_tb303.c (Stephane Schmitz, GPL-3.0) and the tables the shim builds the way the
 * firmware's gen_tables.py does (minitone303-wasm/src/minitone303_shim.c build_tables): the cutoff knob, the
 * ladder with its output between the third and fourth pole, tb_envcut, the accent, the drive's softclip, the
 * square's width and the amp ADSR of the voice host.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

export type MiniTone303Group = 'vcoVcf' | 'envOut' | 'amp';
export interface MiniTone303Plot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear', height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale, series: () => [] });

/** The firmware's knob time: 10000^(v / 127) ms (ENV_LIN / ENV_EXP in gen_tables.py) */
export const knobMs = (v: number): number => 10000 ** (v / 127);
/** Cutoff in cutoff-knob steps (0..127, fractional) to Hz: 30 * (16000 / 30)^(c / 127) (SVF_G) */
export const cutoffHz = (c: number): number => 30 * (16000 / 30) ** (Math.max(0, Math.min(127, c)) / 127);

/** Ladder magnitude in dB: G = 1 / (1 + j f/fc) per stage, y4 = G^4 / (1 + k G^4), out = (y3 + y4) / 2, k = 4 RES / 127 */
export function ladderDb(hz: number, cutoff: number, res: number): number {
  const x = hz / cutoff;
  const d = 1 / (1 + x * x);
  const g: [number, number] = [d, -x * d];
  const mul = (a: [number, number], b: [number, number]): [number, number] => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const g3 = mul(mul(g, g), g), g4 = mul(g3, g);
  const k = Math.min(4 - 64 / 4096, (4 * res) / 127);
  const den: [number, number] = [1 + k * g4[0], k * g4[1]];
  const num: [number, number] = [(g3[0] + g4[0]) / 2, (g3[1] + g4[1]) / 2];
  return 20 * Math.log10(Math.hypot(...num) / Math.hypot(...den));
}

/**
 * Filter envelope as the cutoff in Hz at time t: e = exp(-t / tau), tau = knobMs(DEC) / 4600 (ENV_EXP), accent decays
 * with ENV_EXP[84]; cut = CUT + e * amount * 52 / 127 steps (tb_envcut), amount = ENVM (+ ENVM * ACNT / 256 accented)
 */
export function envCutoffHz(t: number, cut: number, envm: number, dec: number, acnt: number, accent: boolean): number {
  const tau = knobMs(accent ? 84 : dec) / 4600;
  const amount = envm + (accent ? (envm * acnt) / 256 : 0);
  return cutoffHz(cut + Math.exp(-t / tau) * amount * (13312 / 32768) * (127 / 128));
}

/** Drive into the filter: 0.75 x, then tanh(0.75 x (1 + DRV / 64)) when DRV > 0 (softclip, TANH_Q15) */
export const driveShape = (x: number, drv: number): number => (drv > 0 ? Math.tanh(0.75 * x * (1 + drv / 64)) : 0.75 * x);

/** Square width as a fraction of the cycle: (PW * 28 + 520) / 4096 (tb_render pw, osc_pulse) */
export const pulseDuty = (pw: number): number => (pw * 28 + 520) / 4096;

/** Oscillator over phase in cycles: the saw, or osc_pulse = (saw(p) - saw(p + d)) / 2, both times 0.75 (the pulse sits at -d / 1 - d) */
export function oscSample(phase: number, wave: number, pw: number): number {
  const p = phase - Math.floor(phase);
  if (wave < 0.5) return 0.75 * (2 * p - 1);
  const d = pulseDuty(pw);
  return 0.75 * (p < 1 - d ? -d : 1 - d);
}

/** Amp ADSR level at t with the gate open for `hold` s: linear attack, exponential decay and release (tau = ms / 4.6) */
export function ampLevel(t: number, a: number, d: number, s: number, r: number, hold: number): number {
  const ta = knobMs(a) / 1000, sus = s / 127;
  const gate = (u: number) => (u < ta ? u / ta : sus + (1 - sus) * Math.exp(-(u - ta) / (knobMs(d) / 4600)));
  return t < hold ? gate(t) : gate(hold) * Math.exp(-(t - hold) / (knobMs(r) / 4600));
}

export function miniTone303Plots(get: (key: string) => number, colors: string[]): Record<MiniTone303Group, MiniTone303Plot[]> {
  const [a, b] = [colors[0] ?? '', colors[1] ?? colors[0] ?? ''];
  const cut = get('cutoff'), res = get('resonance'), envm = get('envMod'), dec = get('decay'), acnt = get('accent');
  const fc = cutoffHz(cut);
  const freqs = logFrequencies(96, 20, 20000);
  const times = linspace(0, 1.5, 96);
  const phases = linspace(0, 2, 192);
  const xs = linspace(-1, 1, 96);
  const hold = 0.6;
  const ampTimes = linspace(0, 1.5, 96);
  return {
    vcoVcf: [
      { curve: curve('Ladder Filter', [20, 20000], [-48, 24], 'log'),
        series: [{ points: freqs.map((f) => [f, Math.max(-48, ladderDb(f, fc, res))]), color: a, fill: true }],
        readout: `${fmtHz(fc)} / Resonance ${Math.round((res / 127) * 100)}%` },
      { curve: curve('Oscillator', [0, 2], [-1.6, 1.6]),
        series: [{ points: phases.map((p) => [p, oscSample(p, get('wave'), get('pulseWidth'))]), color: a }],
        readout: get('wave') >= 0.5 ? `Square ${Math.round(pulseDuty(get('pulseWidth')) * 100)}%` : 'Saw' },
    ],
    envOut: [
      { curve: curve('Filter Envelope', [0, 1.5], [20, 20000]),
        series: [
          { points: times.map((t) => [t, envCutoffHz(t, cut, envm, dec, acnt, false)]), color: a },
          { points: times.map((t) => [t, envCutoffHz(t, cut, envm, dec, acnt, true)]), color: b },
        ],
        readout: `Decay ${fmtMs(knobMs(dec))} / Accent ${fmtMs(knobMs(84))}` },
      { curve: curve('Drive', [-1, 1], [-1, 1]),
        series: [{ points: xs.map((x) => [x, driveShape(x, get('drive'))]), color: a }],
        readout: `Gain ${(0.75 * (1 + get('drive') / 64)).toFixed(2)}` },
    ],
    amp: [
      { curve: curve('Amp Envelope', [0, 1.5], [0, 1]),
        series: [{ points: ampTimes.map((t) => [t, ampLevel(t, get('attack'), get('ampDecay'), get('sustain'), get('release'), hold)]), color: a, fill: true }],
        readout: `Attack ${fmtMs(knobMs(get('attack')))} / Release ${fmtMs(knobMs(get('release')))}` },
    ],
  };
}
