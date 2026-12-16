/**
 * monkCurves.ts - what the Monk Vocal Synth knobs do, as plot lines. Every law is the engine's own
 * (monk-wasm/upstream/dsp, MonkSynth by Jonathan Taylor, MIT):
 * - voice.c build_formant_tables + lookup_formant: the vowel knob walks a Catmull-Rom spline through the five
 *   vowels a e i o u; compute_grain scales every formant by head_size * 0.5 + 0.75.
 * - voice.c compute_grain + build_window_and_decay + build_aspiration: one grain is three sines at the formants,
 *   each decaying as exp(-pi * bandwidth * t), plus two breath sines (~4951 Hz and ~3802 Hz) at the Breath
 *   level, times the grain window (1.8 ms rise, cut from 13 ms on), 20 ms long.
 * - voice.c compute_vibrato: depth (vibrato + 0.2) semitones, rate scale 4^(rate * 2 - 1), randomised 5..7.
 * - voice.c glide: 12 / ((glide + 0.01) * sr) semitones per sample.
 * - voice.c envelope: linear stages, attack and release at least 3 ms (monk_shim.c: times = knob * 5 s).
 * - synth.c detuned_hz + apply_voice_spread: voice i of n sits at detune * (i / (n - 1) * 2 - 1) cents and head
 *   size base + spread * (same position).
 * - delay.c: taps at 13653 and 17570 samples (44.1 kHz) times 0.1 + rate * 1.9, feedback 0.5; the k-th echo is
 *   mix * (0.5 * mix)^(k - 1).
 *
 * Inputs are knob values 0..1 (parameter value / 10000) except unison (voice count 1..10).
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { MonkGroup } from '@/engine/monk/monkParams';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

const SAMPLE_RATE = 44100;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/* ---------------------------------------------------------------- formants --- */

/** FORMANT_FREQS, vowels a e i o u. */
const FORMANT_FREQS: ReadonlyArray<readonly number[]> = [
  [280, 450, 800, 350, 270],
  [600, 800, 1150, 2000, 2140],
  [2240, 2830, 2900, 2800, 2950],
];
/** FORMANT_BW */
export const FORMANT_BW = [32.5, 47.5, 62.5] as const;

/** lookup_formant (spline exact, without the table step): formant f's frequency at vowel 0..1, before head size. */
export function formantAt(f: number, vowel: number): number {
  const pts = FORMANT_FREQS[f];
  const padded = [pts[0], pts[0], pts[1], pts[2], pts[3], pts[4], pts[4]];
  const x = clamp01(vowel) * 4;
  const seg = Math.min(3, Math.floor(x));
  const t = x - seg;
  const [p0, p1, p2, p3] = padded.slice(seg, seg + 4);
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

export const formantScale = (headSize: number): number => clamp01(headSize) * 0.5 + 0.75;

/** The three formant frequencies the grain uses. */
export const formants = (vowel: number, headSize: number): number[] =>
  [0, 1, 2].map((f) => formantAt(f, vowel) * formantScale(headSize));

/** Magnitude (dB, peak 0) of the grain's three damped sines: each is a resonance, exp(-pi*BW*t)*sin(2*pi*F*t). */
export function formantSpectrumDb(vowel: number, headSize: number, freqs: readonly number[]): number[] {
  const fs = formants(vowel, headSize);
  const mag = freqs.map((hz) => {
    let re = 0;
    let im = 0;
    fs.forEach((F, f) => {
      // Laplace transform of e^{-a t} sin(w0 t) at s = j w: w0 / ((a + j w)^2 + w0^2)
      const a = Math.PI * FORMANT_BW[f];
      const w = 2 * Math.PI * hz;
      const w0 = 2 * Math.PI * F;
      const dr = a * a - w * w + w0 * w0;
      const di = 2 * a * w;
      const d = dr * dr + di * di;
      re += (w0 * dr) / d;
      im += (-w0 * di) / d;
    });
    return Math.hypot(re, im);
  });
  const peak = Math.max(...mag, 1e-12);
  return mag.map((m) => 20 * Math.log10(Math.max(m / peak, 1e-6)));
}

/** build_window_and_decay: the grain window at sample i. */
function grainWindow(i: number): number {
  const attack = Math.trunc(SAMPLE_RATE * 0.0018);
  const releaseStart = Math.trunc(SAMPLE_RATE * 0.013);
  const releaseLen = Math.trunc(SAMPLE_RATE * 0.007);
  if (i < attack) return 0.5 * (1 - Math.cos((Math.PI * i) / attack));
  if (i >= releaseStart) return 0.5 * (1 - Math.cos((Math.PI * (releaseLen + i)) / releaseLen));
  return 1;
}

/** compute_grain over time: [ms, sample]. */
export function grainPoints(vowel: number, headSize: number, breath: number, count = 400): Array<[number, number]> {
  const fs = formants(vowel, headSize);
  const n = Math.trunc(SAMPLE_RATE * 0.02);
  const p1 = SAMPLE_RATE * 0.000202;
  const p2 = SAMPLE_RATE * 0.000263;
  const decay = (k: number) => Math.exp((-50 * Math.PI * k) / SAMPLE_RATE);
  const points: Array<[number, number]> = [];
  for (let j = 0; j < count; j++) {
    const i = Math.round((j / (count - 1)) * (n - 1));
    const t = i / SAMPLE_RATE;
    let s = 0;
    fs.forEach((F, f) => { s += Math.sin(2 * Math.PI * F * t) * decay((FORMANT_BW[f] * i) / 50); });
    s += (Math.sin((2 * Math.PI * i) / p1) * decay(i * 3) + Math.sin((2 * Math.PI * i) / p2) * decay(i * 3.5)) * clamp01(breath);
    points.push([t * 1000, s * grainWindow(i)]);
  }
  return points;
}

/* ------------------------------------------------------------------- pitch --- */

/** compute_vibrato drawn with the middle jitter (6): [seconds, semitones]. */
export function vibratoPoints(vibrato: number, rate: number, seconds = 2, count = 200): Array<[number, number]> {
  const depth = clamp01(vibrato) + 0.2;
  const hz = (clamp01(vibrato) * 0.2 + 1) * 6 * 4 ** (clamp01(rate) * 2 - 1);
  return linspace(0, seconds, count).map((t) => [t, depth * Math.sin(2 * Math.PI * hz * t)]);
}

/** Glide rate in semitones per second (0 = jump). */
export const glideSemitonesPerSecond = (glide: number): number => (glide > 0.001 ? 12 / (glide + 0.01) : Infinity);

/** A 12-semitone glide over time: [seconds, semitones reached]. */
export function glidePoints(glide: number): Array<[number, number]> {
  const rate = glideSemitonesPerSecond(glide);
  const t = Number.isFinite(rate) ? 12 / rate : 0;
  return [[0, 0], [t, 12], [Math.max(t * 1.25, 0.05), 12]];
}

/* ---------------------------------------------------------------- envelope --- */

/** Linear ADSR, held one second: [seconds, level]. Knob values 0..1 = 0..5 s. */
export function envelopePoints(attack: number, decay: number, sustain: number, release: number): Array<[number, number]> {
  const a = Math.max(clamp01(attack) * 5, 0.003);
  const d = clamp01(decay) * 5;
  const r = Math.max(clamp01(release) * 5, 0.003);
  const s = clamp01(sustain);
  const hold = 1;
  return [[0, 0], [a, 1], [a + d, s], [a + d + hold, s], [a + d + hold + r * s, 0]];
}

/* ------------------------------------------------------------------ unison --- */

export interface UnisonVoice { cents: number; headSize: number }

/** detuned_hz + apply_voice_spread: each unison voice's detune (cents) and head size. */
export function unisonVoices(count: number, detuneCents: number, spread: number, baseHead: number): UnisonVoice[] {
  const n = Math.max(1, Math.round(count));
  return Array.from({ length: n }, (_, i) => {
    const pos = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    return { cents: detuneCents * pos, headSize: clamp01(baseHead + spread * pos) };
  });
}

/* ------------------------------------------------------------------- delay --- */

/** The left and right tap times in seconds. */
export const delayTimes = (rate: number): [number, number] => {
  const k = 0.1 + clamp01(rate) * 1.9;
  return [(13653 * k) / SAMPLE_RATE, (17570 * k) / SAMPLE_RATE];
};

/** Echo k (1-based) level: mix * (0.5 * mix)^(k - 1). */
export const echoLevel = (mix: number, k: number): number => clamp01(mix) * (0.5 * clamp01(mix)) ** (k - 1);

/* ------------------------------------------------------------------- plots --- */

export interface MonkPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number], xScale: 'linear' | 'log' = 'linear', height = 72): ResolvedCurve =>
  ({ label, xDomain, yDomain, height, xScale, series: () => [] });

const stems = (xs: number[], ys: number[], y0 = 0): Array<[number, number]> =>
  xs.flatMap((x, i) => [[x, y0], [x, ys[i]], [x, y0]] as Array<[number, number]>);

/**
 * Each section's plots. `get` reads the raw parameter value by key (0..10000, unison 1..10). `colors` are theme
 * colours for the series, in order.
 */
export function monkPlots(get: (key: string) => number, colors: readonly string[]): Partial<Record<MonkGroup, MonkPlot[]>> {
  const k = (key: string) => get(key) / 10000;
  const c = (i: number) => colors[i % colors.length];
  const vowel = k('vowel');
  const head = k('head_size');

  const freqs = logFrequencies(160, 100, 6000);
  const fs = formants(vowel, head);
  const db = formantSpectrumDb(vowel, head, freqs);
  const spectrum: MonkPlot = {
    curve: curve('Formants', [100, 6000], [-48, 0], 'log'),
    series: [{ points: freqs.map((f, i): [number, number] => [f, db[i]]), color: c(0), fill: true }],
    readout: fs.map(fmtHz).join(' / '),
  };
  const grain: MonkPlot = {
    curve: curve('Grain', [0, 20], [-3.5, 3.5]),
    series: [{ points: grainPoints(vowel, head, k('breath')), color: c(1) }],
    readout: `Breath ${Math.round(k('breath') * 100)}%`,
  };

  const vib = vibratoPoints(k('vibrato'), k('vibrato_rate'));
  const vibDepth = k('vibrato') + 0.2;
  const glideRate = glideSemitonesPerSecond(k('glide'));
  const glide = glidePoints(k('glide'));
  const glideEnd = Math.max(glide[glide.length - 1][0], 0.05);

  const env = envelopePoints(k('attack'), k('decay'), k('sustain'), k('release'));
  const envEnd = env[env.length - 1][0];

  const voices = unisonVoices(get('unison'), k('unison_detune') * 50, k('voice_spread') * 0.5, head);
  const maxCents = Math.max(50, ...voices.map((v) => Math.abs(v.cents)));

  const [tl, tr] = delayTimes(k('delay_rate'));
  const mix = k('delay_mix');
  const echoes = [1, 2, 3, 4, 5, 6];
  const delayEnd = tr * 6.2;

  return {
    voice: [spectrum, grain],
    pitch: [
      {
        curve: curve('Vibrato', [0, 2], [-1.3, 1.3]),
        series: [{ points: vib, color: c(0) }],
        readout: `+/-${vibDepth.toFixed(2)} st`,
      },
      {
        curve: curve('Glide (one octave)', [0, glideEnd], [0, 13]),
        series: [{ points: glide, color: c(1) }],
        readout: Number.isFinite(glideRate) ? fmtMs((12 / glideRate) * 1000) : 'Jump',
      },
    ],
    envelope: [{
      curve: curve('Amplitude Envelope', [0, envEnd], [0, 1.05]),
      series: [{ points: env, color: c(0), fill: true }],
      readout: `${fmtMs(env[1][0] * 1000)} / ${Math.round(k('sustain') * 100)}%`,
    }],
    unison: [
      {
        curve: curve('Voice Detune (cents)', [-maxCents * 1.1, maxCents * 1.1], [0, 1.1]),
        series: [{ points: stems(voices.map((v) => v.cents), voices.map(() => 1 / Math.sqrt(voices.length))), color: c(0) }],
        readout: `${voices.length} voice${voices.length > 1 ? 's' : ''}`,
      },
      {
        curve: curve('Voice Head Size', [0, 1], [0, 1.1]),
        series: [{ points: stems(voices.map((v) => v.headSize), voices.map(() => 1)), color: c(1) }],
      },
    ],
    delay: [{
      curve: curve('Echoes', [0, delayEnd], [0, 1.05]),
      series: [
        { points: [[0, 0], [0, 1], [0, 0], ...stems(echoes.map((e) => tl * e), echoes.map((e) => echoLevel(mix, e)))], color: c(0) },
        { points: stems(echoes.map((e) => tr * e), echoes.map((e) => echoLevel(mix, e))), color: c(1) },
      ],
      readout: `${fmtMs(tl * 1000)} / ${fmtMs(tr * 1000)}`,
    }],
  };
}
