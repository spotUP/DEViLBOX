/**
 * Sample enhancer stages shared by the real render (SampleProcessing.ts, OfflineAudioContext) and the
 * live knob preview: the shaper curves and filter settings live here once, and previewEnhanceChannel
 * re-runs the same graph in plain JS (Web Audio biquad + waveshaper formulas) so the Sample Editor can
 * redraw an estimate of the result on every knob move without rendering offline.
 */

/** Exciter: high-passed copy through the drive curve, air shelf, mixed over a power-constant dry. */
export const EXCITER_AIR_SHELF = { frequency: 8000, gainDb: 4 };
export const EXCITER_HIGHPASS_Q = 0.707;
/** Transient punch: dry plus a resonant high-passed copy scaled by amount. */
export const PUNCH_HIGHPASS = { frequency: 3000, q: 1.5 };
export const punchGain = (amount: number): number => (amount / 100) * 1.5;
export const exciterDryGain = (mix: number): number => Math.sqrt(1 - mix / 100);
/** The exciter renders at least at 44.1 kHz so its 8 kHz shelf has room above an Amiga rate. */
export const exciterRenderRate = (sampleRate: number): number => Math.max(sampleRate, 44100);

const CURVE_SIZE = 8192;

export function exciterCurve(drive: number): Float32Array {
  const curve = new Float32Array(CURVE_SIZE);
  const k = drive / 5;
  for (let i = 0; i < CURVE_SIZE; i++) {
    const x = (i * 2) / CURVE_SIZE - 1;
    curve[i] = (1 + k) * x / (1 + k * Math.abs(x));
  }
  return curve;
}

export function denoiseCurve(thresholdDb: number): Float32Array {
  const curve = new Float32Array(CURVE_SIZE);
  const threshLinear = Math.pow(10, thresholdDb / 20);
  const softEdge = threshLinear * 0.2;
  for (let i = 0; i < CURVE_SIZE; i++) {
    const x = (i * 2) / CURVE_SIZE - 1;
    const absX = Math.abs(x);
    const sign = x < 0 ? -1 : 1;
    if (absX < threshLinear - softEdge) curve[i] = 0;
    else if (absX < threshLinear + softEdge) {
      const t = (absX - (threshLinear - softEdge)) / (softEdge * 2);
      curve[i] = sign * x * (t * t);
    } else curve[i] = x;
  }
  return curve;
}

export type EnhancePreviewStage =
  | { kind: 'exciter'; drive: number; mix: number; frequency: number }
  | { kind: 'denoise'; threshold: number }
  | { kind: 'punch'; amount: number };

/** WaveShaperNode lookup: x in -1..1 mapped onto the curve with linear interpolation, clamped at the ends. */
function shape(curve: Float32Array, x: number): number {
  const n = curve.length - 1;
  const v = (n * (x + 1)) / 2;
  if (v <= 0) return curve[0];
  if (v >= n) return curve[n];
  const i = Math.floor(v);
  return curve[i] + (curve[i + 1] - curve[i]) * (v - i);
}

type Coeffs = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** Web Audio BiquadFilterNode coefficients (Audio EQ Cookbook; highpass Q is in dB per the spec, bandpass Q is linear). */
export function biquad(type: 'highpass' | 'highshelf' | 'bandpass', freq: number, sampleRate: number, qOrGainDb: number): Coeffs | null {
  const f = freq / (sampleRate / 2);
  if (f >= 1) return type === 'highshelf' ? null : [0, 0, 0, 0, 0]; // spec: highpass and bandpass at Nyquist are silent, shelf is unity
  const w0 = Math.PI * f, cos = Math.cos(w0), sin = Math.sin(w0);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'highpass') {
    const alpha = sin / (2 * Math.pow(10, qOrGainDb / 20));
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    const alpha = sin / (2 * qOrGainDb);
    b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else {
    const A = Math.pow(10, qOrGainDb / 40), alpha = (sin / 2) * Math.SQRT2, s = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cos + s); b1 = -2 * A * ((A - 1) + (A + 1) * cos); b2 = A * ((A + 1) + (A - 1) * cos - s);
    a0 = (A + 1) - (A - 1) * cos + s; a1 = 2 * ((A - 1) - (A + 1) * cos); a2 = (A + 1) - (A - 1) * cos - s;
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

export function filter(x: Float32Array, c: Coeffs | null): Float32Array {
  if (!c) return x;
  const [b0, b1, b2, a1, a2] = c;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const out = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = out; y[i] = out;
  }
  return y;
}

/** shortcut: linear interpolation where Web Audio resamples the source itself; upgrade if the estimate drifts. */
function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const len = Math.ceil((x.length / from) * to);
  const y = new Float32Array(len), step = from / to;
  for (let i = 0; i < len; i++) {
    const p = i * step, j = Math.floor(p), t = p - j;
    y[i] = (x[j] ?? 0) + ((x[j + 1] ?? 0) - (x[j] ?? 0)) * t;
  }
  return y;
}

/** Estimate of one channel after an enhancer stage; same output rate and length as the real render. */
export function previewEnhanceChannel(input: Float32Array, sampleRate: number, stage: EnhancePreviewStage): { data: Float32Array; sampleRate: number } {
  if (stage.kind === 'denoise') {
    const curve = denoiseCurve(stage.threshold);
    return { data: input.map((v) => shape(curve, v)), sampleRate };
  }
  if (stage.kind === 'punch') {
    const hp = filter(input, biquad('highpass', PUNCH_HIGHPASS.frequency, sampleRate, PUNCH_HIGHPASS.q));
    const g = punchGain(stage.amount);
    return { data: input.map((v, i) => v + hp[i] * g), sampleRate };
  }
  const rate = exciterRenderRate(sampleRate);
  const x = resample(input, sampleRate, rate);
  const curve = exciterCurve(stage.drive);
  const wet = filter(
    filter(x, biquad('highpass', stage.frequency, rate, EXCITER_HIGHPASS_Q)).map((v) => shape(curve, v)),
    biquad('highshelf', EXCITER_AIR_SHELF.frequency, rate, EXCITER_AIR_SHELF.gainDb),
  );
  const dry = exciterDryGain(stage.mix), mix = stage.mix / 100;
  return { data: x.map((v, i) => v * dry + wet[i] * mix), sampleRate: rate };
}

/** previewEnhanceChannel over every channel, as an AudioBuffer for the Sample Editor's waveform. */
export function previewEnhanceBuffer(buffer: AudioBuffer, stage: EnhancePreviewStage): AudioBuffer {
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, c) => previewEnhanceChannel(buffer.getChannelData(c), buffer.sampleRate, stage));
  const out = new AudioBuffer({ length: chans[0].data.length, sampleRate: chans[0].sampleRate, numberOfChannels: chans.length });
  chans.forEach((ch, c) => out.copyToChannel(ch.data as Float32Array<ArrayBuffer>, c));
  return out;
}
