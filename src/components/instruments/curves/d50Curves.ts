/**
 * d50Curves.ts - what the D-50's values do, as plot lines. The laws are the engine's own
 * (d50-wasm/upstream/d5_engine): SynthVoice block setup and next() (the LA32 wave: cosine edges set by the cutoff,
 * pulse law, resonance sine), build_tvf_env and build_tva_env (segment times), PitchEnv (tick table), Lfo, and
 * Equalizer (first-order low shelf, peaking high band, headroom). Envelopes are drawn without key follow.
 *
 * The chip has no filter in the usual sense: the cutoff shapes the edges of the wave itself. So the filter section
 * draws the wave it leaves, not a frequency response.
 */
import { d50ByteKey } from '@/engine/d50/d50Patch';
import { D50_EQ_HIGH_HZ, D50_EQ_HIGH_Q, D50_EQ_LOW_HZ } from '@/engine/d50/d50Params';
import type { CurveDescriptor } from '@/types/synthPanel';
import { fmtHz, fmtMs, logFrequencies } from './commonCurveModels';

type Point = [number, number];
type ByteAt = (byte: number) => number;
type Get = (key: string) => number;
const reader = (get: Get, base: number): ByteAt => (byte) => get(d50ByteKey(base + byte));
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

// ── Wave (d5_synth_voice.h) ──
const RESONANCE_DECAY = [31, 16, 12, 8, 5, 3, 2, 1];
/** base_cv_ at middle C, before the envelope. */
const CUTOFF_CEILING = 216;
export function d50WavePoints(o: { sawtooth: boolean; pulseWidth: number; cutoff: number; resonance: number }, count = 400): Point[] {
  const cv = Math.min(CUTOFF_CEILING, o.cutoff * 2 + 54);
  const open = cv > 128;
  const e = open ? 0.5 * 2 ** (-(cv - 128) / 16) : 0.5;
  const pw = clamp(o.pulseWidth * 2.55, 0, 255);
  const shelf = Math.max(0, (pw < 192 ? 2 ** (-1 - pw / 64) : 1 / 16) - e);
  const fade = cv < 128 ? 2 ** (-(128 - cv) / 8) : 1;
  const res = o.resonance + 1;
  const amp = open && o.resonance > 0 ? 2 ** (1 - (32 - res) / 4) * (cv < 144 ? Math.sin((2 * Math.PI * (cv - 128)) / 64) : 1) : 0;
  const decay = RESONANCE_DECAY[Math.min(7, res >> 2)];
  const half = e + shelf;
  return Array.from({ length: count + 1 }, (_, i): Point => {
    const phase = i / count;
    const rel = (phase + e / 2) % 1;
    let y = rel < e ? -Math.cos((Math.PI * rel) / e) : rel < e + shelf ? 1 : rel < 2 * e + shelf ? Math.cos((Math.PI * (rel - e - shelf)) / e) : -1;
    y *= fade;
    if (amp > 0) {
      const second = phase >= half;
      const over = (second ? phase - half : phase) / e;
      let ring = (second ? -1 : 1) * Math.sin(Math.PI * over) * 2 ** (-(decay + (second ? 0.25 : 0)) * over / 8);
      const near = phase >= 1 - e / 2 ? phase - 1 : phase >= half - e / 2 && phase >= e / 2 ? phase - half : phase;
      if (near < e / 2) {
        const w = Math.sin((Math.PI * near) / e);
        ring *= near < 0 ? w * w : Math.abs(w);
      }
      y += ring * amp;
    }
    return [phase, o.sawtooth ? y * Math.cos(2 * Math.PI * phase) : y];
  });
}
const waveCurve = (base: number, label: string, filtered: boolean): CurveDescriptor => ({
  label, xDomain: [0, 1], yDomain: filtered ? [-2, 2] : [-1.1, 1.1],
  series: (get) => {
    const at = reader(get, base);
    return [{ points: d50WavePoints({ sawtooth: at(6) === 1, pulseWidth: at(8), cutoff: filtered ? at(13) : 100, resonance: filtered ? at(14) : 0 }) }];
  },
});
export const d50WaveCurve = (base: number): CurveDescriptor => waveCurve(base, 'Synthesized wave, one cycle', false);
export const d50FilterCurve = (base: number): CurveDescriptor => waveCurve(base, 'Wave after the filter, one cycle', true);

// ── Envelopes (d5_env.h) ──
const RAMP_CLOCK = 64000;
/** kTickHz: the clock of the pitch envelope and the LFOs. */
const TICK_HZ = 100000 / 1024;
/** kEnvLaw: index steps a segment is longer for a shorter distance. */
const law = (distance: number): number => (distance <= 0 ? 1 : Math.max(0, Math.floor(8 * Math.log2(103 / Math.min(101, distance)))));
const rampSeconds = (distance: number, index: number): number => (distance <= 0 ? 0 : (distance * 2 ** (clamp(index, 1, 127) / 8)) / RAMP_CLOCK);
const stretched = (time: number): number => time + (time >> 2);

export interface D50Envelope { times: number[]; levels: number[] }
/** Filter envelope: seconds of the five segments, levels 0 to 100. */
export function d50FilterEnvelope(at: ByteAt): D50Envelope {
  // d5_voice.h at velocity 64: the bias is 109 at every velocity setting
  const depth = Math.min(255, (at(18) * 109) >> 6);
  const levels = [at(27), at(28), at(29), at(30), at(31) ? 100 : 0];
  const chip = (from: number, to: number) => Math.floor((Math.abs(to - from) * depth) / 256);
  const times = [0, 1, 2, 3].map((k) => {
    const distance = chip(k ? levels[k - 1] : 0, levels[k]);
    return rampSeconds(distance, law(distance) + (k ? Math.min(127, stretched(Math.max(1, at(22 + k)))) : at(22)));
  });
  return { levels, times: [...times, rampSeconds(chip(levels[3], levels[4]), stretched(at(26)))] };
}
/** Amplifier envelope: the levels are logarithmic steps, 16 to the doubling. */
export function d50AmplifierEnvelope(at: ByteAt): D50Envelope {
  const levels = [at(44), at(45), at(46), at(47), at(48) ? 100 : 0];
  const times = [0, 1, 2, 3].map((k) => {
    if (!k) return levels[0] ? rampSeconds(160 + levels[0], at(39) + (law(levels[0]) >> 1)) * 0.53 : 0;
    const distance = Math.abs(levels[k] - levels[k - 1]);
    return rampSeconds(distance, law(distance) + Math.min(127, stretched(Math.max(1, at(39 + k)))));
  });
  return { levels, times: [...times, rampSeconds(Math.abs(levels[4] - levels[3]), stretched(at(43)))] };
}
/** kPEnvTicks: pitch envelope segment lengths in ticks. */
const PITCH_TICKS = [
  1, 1, 2, 3, 4, 5, 6, 7, 9, 11, 13, 15, 17, 19, 21, 23, 26, 29, 32, 36, 40, 44, 49, 55, 61, 68, 76, 84, 94, 105, 117, 130, 144, 160,
  180, 200, 224, 248, 288, 308, 344, 384, 428, 476, 532, 592, 660, 736, 820, 916, 1020,
];
/** Pitch envelope: from Level 0 over Level 1 and 2 to Sustain, then End after the key. Levels -50 to 50. */
export function d50PitchEnvelope(at: ByteAt): D50Envelope & { start: number } {
  const seconds = (time: number) => PITCH_TICKS[clamp(time, 0, 50)] / TICK_HZ;
  return {
    start: at(17) - 50, levels: [at(18), at(19), at(20), at(21)].map((v) => v - 50),
    times: [at(13), at(14), at(15), at(16)].map(seconds),
  };
}

/** The key is held for a fifth of the plot after the last segment before it is let go. */
function envelopePoints(env: D50Envelope, start: number, shape: (level: number) => number): Point[] {
  const held = env.times.slice(0, -1).reduce((a, b) => a + b, 0);
  const release = env.times[env.times.length - 1];
  const hold = Math.max(0.05, (held + release) / 4);
  const points: Point[] = [[0, shape(start)]];
  let x = 0;
  let level = start;
  const go = (seconds: number, to: number) => {
    for (let i = 1; i <= 16; i++) points.push([x + (seconds * i) / 16, shape(level + ((to - level) * i) / 16)]);
    x += seconds; level = to;
  };
  env.times.forEach((seconds, k) => {
    if (k === env.times.length - 1) go(hold, level);
    go(seconds, env.levels[k]);
  });
  return points;
}
const loudness = (level: number): number => (level <= 0 ? 0 : 2 ** ((level - 100) / 16));
function envelopeCurve(label: string, points: (get: Get) => Point[], yDomain: [number, number], times: (get: Get) => number[], fill: boolean): CurveDescriptor {
  return {
    label, yDomain, xUnit: 's',
    xDomain: (get) => { const p = points(get); return [0, Math.max(0.01, p[p.length - 1][0])]; },
    series: (get) => [{ points: points(get), fill }],
    readout: (get) => times(get).map((t, i) => `T${i + 1} ${fmtMs(t * 1000)}`).join('  '),
  };
}
export const d50FilterEnvelopeCurve = (base: number): CurveDescriptor => envelopeCurve(
  'Filter envelope, percent of its depth', (get) => envelopePoints(d50FilterEnvelope(reader(get, base)), 0, (v) => v), [0, 100],
  (get) => d50FilterEnvelope(reader(get, base)).times, true);
export const d50AmplifierEnvelopeCurve = (base: number): CurveDescriptor => envelopeCurve(
  'Amplifier envelope', (get) => envelopePoints(d50AmplifierEnvelope(reader(get, base)), 0, loudness), [0, 1],
  (get) => d50AmplifierEnvelope(reader(get, base)).times, true);
export const d50PitchEnvelopeCurve = (base: number): CurveDescriptor => envelopeCurve(
  'Pitch envelope', (get) => { const env = d50PitchEnvelope(reader(get, base)); return envelopePoints(env, env.start, (v) => v); }, [-50, 50],
  (get) => d50PitchEnvelope(reader(get, base)).times, false);

// ── LFO (d5_lfo.h) ──
export const d50LfoHz = (rate: number): number => (Math.min(16383, 16 * 2 ** (rate / 10)) / 65536) * TICK_HZ;
/** Two cycles; a random LFO draws a new level every half cycle, so its steps here are only an example. */
const RANDOM_STEPS = [0.6, -0.8, 0.2, 0.9];
function lfoValue(wave: number, phase: number): number {
  const p = phase % 1;
  if (wave === 1) return 1 - 2 * p;
  if (wave === 2) return p < 0.5 ? 1 : 0;
  if (wave === 3) return RANDOM_STEPS[Math.min(3, Math.floor(phase * 2))];
  return p < 0.5 ? 1 - 4 * p : 4 * p - 3;
}
const LFO_WINDOW = 1;
export const d50LfoCurve = (base: number, n: 1 | 2 | 3): CurveDescriptor => ({
  label: `LFO ${n}, one second`, xDomain: [0, LFO_WINDOW], yDomain: [-1.1, 1.1], xUnit: 's',
  series: (get) => {
    const at = reader(get, base + 21 + n * 4);
    const hz = d50LfoHz(at(1));
    return [{ points: Array.from({ length: 401 }, (_, i): Point => [(i / 400) * LFO_WINDOW, at(0) === 3 ? RANDOM_STEPS[Math.floor((i / 400) * LFO_WINDOW * hz * 2) % 4] : lfoValue(at(0), (i / 400) * LFO_WINDOW * hz)]) }];
  },
  readout: (get) => { const hz = d50LfoHz(reader(get, base + 21 + n * 4)(1)); return `${hz.toFixed(hz < 10 ? 2 : 1)} Hz`; },
});

// ── Equalizer (d5_effects.h) ──
export function d50EqualizerDb(at: ByteAt, freq: number): number {
  const low = D50_EQ_LOW_HZ[at(37)], lowGain = at(38) - 12, high = D50_EQ_HIGH_HZ[at(39)], q = D50_EQ_HIGH_Q[at(40)], highGain = at(41) - 12;
  const zero = low * 10 ** (lowGain / 20);
  const shelf = 10 * Math.log10((freq ** 2 + zero ** 2) / (freq ** 2 + low ** 2));
  // Analogue form of the peaking band: (s^2 + sA/Q + 1) / (s^2 + s/AQ + 1)
  const A = 10 ** (highGain / 40);
  const w = freq / high;
  const middle = (1 - w * w) ** 2;
  const peak = 10 * Math.log10((middle + ((w * A) / q) ** 2) / (middle + (w / (A * q)) ** 2));
  return shelf + peak - (Math.max(0, lowGain) + Math.max(0, highGain)) / 2;
}
export const d50EqualizerCurve = (base: number): CurveDescriptor => ({
  label: 'Equalizer', xScale: 'log', xDomain: [20, 16000], yDomain: [-24, 24], xUnit: 'Hz', yUnit: 'dB',
  series: (get) => { const at = reader(get, base); return [{ points: logFrequencies(160, 20, 16000).map((f): Point => [f, d50EqualizerDb(at, f)]) }]; },
  readout: (get) => { const at = reader(get, base); return `Low ${fmtHz(D50_EQ_LOW_HZ[at(37)])}  High ${fmtHz(D50_EQ_HIGH_HZ[at(39)])}`; },
});
