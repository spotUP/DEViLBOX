/**
 * fm1ambCurves.ts - what the AMB-1 knobs do, as plot lines. Every law is the engine's own
 * (fm1amb-wasm/upstream/amb.c, charlesvestal/fm1-amb): apply() (layer and send levels v*v*0.0001, glide_k,
 * swing, hat_f/hat_open), tempo_set (step_len), echo_time (ETIME_BEATS, the 5.6 s tape), drums_pattern
 * (DRUM_KMAX, DRUM_ROT, EN_DRUM_N) and en_euclid (Bjorklund).
 *
 * Inputs are the engine's own integers, read by parameter index (amb.h's enum order).
 * shortcut: Tone (Bright, Swell, Bell tone, Motion) and Setup act on the generative choices, not on a fixed
 * curve, so they have no plot; the pulse's live re-rotations (drum_drift) are left out. Upgrade if a plot
 * must follow the running piece.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtMs } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

/** Parameter indexes: amb.h's enum order. */
export const FM1AMB_CP = {
  PAD: 0, BELLS: 1, BASS: 2, PULSE: 3, HITS: 7, ECHO: 8, ETIME: 9, REVERB: 10, TEMPO: 18, GLIDE: 24,
  SWING: 26, HATS: 27,
} as const;

const EN_DRUM_N = [16, 12, 7];
const DRUM_KMAX = [5, 7, 3];
const DRUM_ROT = [0, 2, 3];
const ETIME_BEATS = [1.5, 2, 3, 4, 8, 16];
const TAPE_N = 62000;
const TAPE_SR = 11025;

/** apply(): layer volumes and the echo/reverb sends */
export const levelOf = (v: number): number => v * v * 0.0001;

/** en_euclid: Bjorklund's k-in-n pattern rotated by `rot`, as a bit mask (LSB = step 0) */
export function euclid(k: number, n: number, rot: number): number {
  if (n <= 0 || n > 32 || k <= 0) return 0;
  k = Math.min(k, n);
  const gb: number[] = [];
  const gl: number[] = [];
  for (let i = 0; i < n; i++) { gb[i] = i < k ? 1 : 0; gl[i] = 1; }
  let ng = n, heads = k, tails = n - k;
  while (tails > 1 && heads > 0) {
    const pairs = Math.min(heads, tails);
    for (let i = 0; i < pairs; i++) {
      gb[i] = (gb[i] | (gb[ng - pairs + i] << gl[i])) >>> 0;
      gl[i] += gl[ng - pairs + i];
    }
    if (heads > tails) { tails = heads - pairs; heads = pairs; } else { tails -= pairs; heads = pairs; }
    ng = heads + tails;
  }
  let m = 0, pos = 0;
  for (let i = 0; i < ng; i++) {
    for (let j = 0; j < gl[i]; j++) if ((gb[i] >>> j) & 1) m |= 1 << ((((pos + j + rot) % n) + n) % n);
    pos += gl[i];
  }
  return m >>> 0;
}

/** drums_pattern: the three drum lanes' hit masks for Hits */
export const drumPatterns = (hits: number): number[] =>
  EN_DRUM_N.map((n, d) => euclid(Math.floor((hits * DRUM_KMAX[d] + 50) / 100), n, DRUM_ROT[d]));

/** tempo_set: a sixteenth, seconds */
export const stepSeconds = (tempo: number): number => 60 / (Math.max(1, tempo) * 4);

/** echo_time: the echo's delay in seconds, stepping down while it does not fit the tape */
export function echoSeconds(etime: number, tempo: number): number {
  let i = Math.min(Math.max(etime, 0), 5);
  const beat = 60 / Math.max(1, tempo);
  let t = ETIME_BEATS[i] * beat;
  while (t * TAPE_SR > TAPE_N - 8 && i > 0) t = ETIME_BEATS[--i] * beat;
  return Math.min(t, (TAPE_N - 8) / TAPE_SR);
}

/** glide_k: the bass glide's one-pole time constant, seconds */
export const glideSeconds = (v: number): number => 0.02 + 0.012 * v;

/** swing: how late the off sixteenths fall, as a share of a step */
export const swingShare = (v: number): number => v * 0.005;

/** hat_open: the open hat's decay to -60 dB (adec = exp(-6.9 / (hat_open * SR))), seconds */
export const hatOpenSeconds = (v: number): number => 0.6 - 0.0035 * v;

export interface Fm1AmbPlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number], height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale: 'linear', series: () => [] });

const stems = (xs: number[], ys: number[]): [number, number][] =>
  xs.flatMap((x, i): [number, number][] => [[x, 0], [x, ys[i]], [x, 0]]);

/** Every plot of the AMB-1 panel, by the title of the section it sits in. */
export function fm1ambPlots(get: (index: number) => number, colors: readonly string[]): Record<string, Fm1AmbPlot[]> {
  const P = FM1AMB_CP;
  const [line, second] = colors;
  const tempo = get(P.TEMPO);

  const layers = [P.PAD, P.BELLS, P.BASS, P.PULSE].map((i) => levelOf(get(i)));
  const layerPlot: Fm1AmbPlot = {
    curve: curve('Layer levels: Pad, Bells, Bass, Pulse', [0, 5], [0, 1]),
    series: [{ color: line, fill: true, points: stems([1, 2, 3, 4], layers) }],
    readout: layers.map((g) => `${Math.round(g * 100)}%`).join('  '),
  };

  const pats = drumPatterns(get(P.HITS));
  const hitsPlot: Fm1AmbPlot = {
    curve: curve('Hits: the three drum lanes, one bar of sixteenths', [0, 16], [0, 3.2]),
    series: pats.map((m, d) => {
      const n = EN_DRUM_N[d];
      const on = Array.from({ length: n }, (_, s) => s).filter((s) => (m >>> s) & 1);
      return {
        color: d === 1 ? (second ?? line) : line,
        points: on.flatMap((s): [number, number][] => [[s + 0.5, d], [s + 0.5, d + 0.8], [s + 0.5, d]]),
      };
    }),
    readout: pats.map((m, d) => `${m.toString(2).split('1').length - 1} of ${EN_DRUM_N[d]}`).join('  '),
  };

  const echo = echoSeconds(get(P.ETIME), tempo);
  const span = Math.max(echo * 4, 1);
  const send = levelOf(get(P.ECHO));
  const spacePlot: Fm1AmbPlot = {
    curve: curve(`Echo taps over ${fmtMs(span * 1000)}`, [0, span], [0, 1]),
    series: [
      { color: line, fill: true, points: stems([1, 2, 3], [send, send, send]).map(([x, y]): [number, number] => [x * echo, y]) },
      { color: second ?? line, points: [[0, levelOf(get(P.REVERB))], [span, levelOf(get(P.REVERB))]] },
    ],
    readout: `echo ${fmtMs(echo * 1000)}  send ${Math.round(send * 100)}%  reverb ${Math.round(levelOf(get(P.REVERB)) * 100)}%`,
  };

  const tau = glideSeconds(get(P.GLIDE));
  const gspan = Math.max(tau * 5, 0.2);
  const glidePlot: Fm1AmbPlot = {
    curve: curve(`Bass glide: one step up, over ${fmtMs(gspan * 1000)}`, [0, gspan], [0, 1]),
    series: [{ color: line, fill: true, points: linspace(0, gspan, 96).map((t): [number, number] => [t, 1 - Math.exp(-t / tau)]) }],
    readout: `time constant ${fmtMs(tau * 1000)}`,
  };

  const step = stepSeconds(tempo);
  const late = swingShare(get(P.SWING));
  const hat = hatOpenSeconds(get(P.HATS));
  const swingPlot: Fm1AmbPlot = {
    curve: curve('Swing: one beat of sixteenths', [0, 4], [0, 1]),
    series: [{ color: line, points: stems([0, 1 + late, 2, 3 + late], [1, 0.7, 0.85, 0.7]) }],
    readout: `${50 + Math.trunc(get(P.SWING) / 4)}%, step ${fmtMs(step * 1000)}`,
  };
  const hatPlot: Fm1AmbPlot = {
    curve: curve('Open hat decay', [0, 0.7], [0, 1]),
    series: [{ color: second ?? line, fill: true, points: linspace(0, 0.7, 96).map((t): [number, number] => [t, Math.exp(-6.9 * t / hat)]) }],
    readout: `falls 60 dB in ${fmtMs(hat * 1000)}`,
  };

  return { Layers: [layerPlot], Motion: [hitsPlot], Space: [spacePlot], Bass: [glidePlot], Pulse: [swingPlot, hatPlot] };
}
