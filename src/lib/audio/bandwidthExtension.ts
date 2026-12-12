/**
 * Bandwidth extension: HiFi-GAN-BWE model 05 (MIT, brentspell/hifi-gan-bwe) regrows the band above a
 * sample's original Nyquist. Output is always 48 kHz, same duration as the input.
 *
 * The ONNX graph (public/models/enhancement/hifi-gan-bwe-05.onnx) already holds the receptive-field
 * padding (6560 samples each side) and the final tanh. Its own pre-processing is LINEAR interpolation
 * from the native rate to 48 kHz (PyTorch interpolate, mode linear, align_corners false), so the model
 * must see the native-rate signal, never one the AudioContext already resampled.
 *
 * Runs where ONNX Runtime runs: the neural-enhancer worker in the app, node in measurements
 * (thoughts/shared/research/2026-12-12-sample-bwe-denoise-models.md).
 */
import type * as OrtModule from 'onnxruntime-web/wasm';

type Ort = typeof OrtModule;
type OrtSession = OrtModule.InferenceSession;

export const BWE_RATE = 48000;
/** Half the receptive field at 48 kHz: a chunk with this much context each side equals one long run. */
export const BWE_CONTEXT = 6560;
/** Output samples per inference call; bounds memory, the output does not depend on it. */
const CHUNK = 2 * BWE_RATE;
/**
 * Gain on the regrown band per unit of enhancer strength. The model alone regrows only 3-6 dB above the
 * native Nyquist, less high end than the A1200 Paula resampler's images give the original MOD, so enhanced
 * songs sounded duller than plain ones (2026-12-12). Calibrated by src/engine/__tests__/enhancedModIsBrighter.test.ts.
 */
export const REGROWN_BOOST_DB = 16;

/** `y` (48 kHz) plus (gain - 1) times its band above `cutoff` Hz: 4th-order Butterworth highpass, in place. */
export function boostAbove(y: Float32Array, cutoff: number, gain: number): void {
  if (gain === 1 || cutoff >= 0.45 * BWE_RATE) return;
  const hp = Float32Array.from(y);
  for (const q of [0.5412, 1.3066]) {
    const w = (2 * Math.PI * cutoff) / BWE_RATE, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    const b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < hp.length; i++) {
      const v = hp[i], o = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = o; hp[i] = o;
    }
  }
  for (let i = 0; i < y.length; i++) y[i] += (gain - 1) * hp[i];
}

/** Scale down to peak 1 when over it, so the 8-bit chip copy and the 16-bit WAV do not clip. */
function limitPeak(y: Float32Array): void {
  let peak = 0;
  for (const v of y) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (let i = 0; i < y.length; i++) y[i] /= peak;
}

/** Output length at 48 kHz for `n` frames at `rate`. */
export function bweLength(n: number, rate: number): number {
  return Math.round((n * BWE_RATE) / rate);
}

/** Linear interpolation to `outLength` samples, sample centres aligned (PyTorch linear, align_corners false). */
export function linearResample(x: Float32Array, outLength: number): Float32Array {
  const n = x.length;
  const out = new Float32Array(outLength);
  if (n === 0) return out;
  const scale = n / outLength;
  for (let i = 0; i < outLength; i++) {
    const src = Math.max(0, (i + 0.5) * scale - 0.5);
    const i0 = Math.min(Math.floor(src), n - 1);
    const i1 = Math.min(i0 + 1, n - 1);
    const t = src - i0;
    out[i] = x[i0] + (x[i1] - x[i0]) * t;
  }
  return out;
}

/** Run the model over a 48 kHz signal in chunks, each with BWE_CONTEXT of real context per side. */
export async function runBwe(ort: Ort, session: OrtSession, x48: Float32Array): Promise<Float32Array<ArrayBuffer>> {
  const n = x48.length;
  const out = new Float32Array(n);
  for (let s = 0; s < n; s += CHUNK) {
    const e = Math.min(n, s + CHUNK);
    const a = Math.max(0, s - BWE_CONTEXT);
    const b = Math.min(n, e + BWE_CONTEXT);
    const input = new ort.Tensor('float32', x48.slice(a, b), [1, 1, b - a]);
    const result = await session.run({ [session.inputNames[0]]: input });
    const y = result[session.outputNames[0]].data as Float32Array;
    out.set(y.subarray(s - a, e - a), s);
  }
  return out;
}

/**
 * Extend `x` (native rate `rate`) to 48 kHz, the band above the native Nyquist times `gain`. With a forward loop (frames of `x`), the loop body is
 * rendered with the loop's own tail before it and its own start after it, the context it has when it
 * repeats, so the regrown band runs continuously over the seam.
 */
export async function extendBandwidth(
  ort: Ort,
  session: OrtSession,
  x: Float32Array,
  rate: number,
  loop?: { start: number; end: number },
  gain = 1,
): Promise<Float32Array<ArrayBuffer>> {
  const total = bweLength(x.length, rate);
  if (!loop || !(loop.start >= 0 && loop.end > loop.start && loop.end <= x.length)) {
    const y = await runBwe(ort, session, linearResample(x, total));
    boostAbove(y, rate / 2, gain);
    limitPeak(y);
    return y;
  }
  const { start, end } = loop;
  const body = x.subarray(start, end);
  // One copy to keep plus enough copies after it to cover the right-hand context.
  const copies = 1 + Math.ceil((BWE_CONTEXT * rate) / BWE_RATE / body.length);
  const ext = new Float32Array(end + copies * body.length);
  ext.set(x.subarray(0, end));
  for (let c = 0; c < copies; c++) ext.set(body, end + c * body.length);
  const y = await runBwe(ort, session, linearResample(ext, bweLength(ext.length, rate)));
  // Filtered before slicing: the body's second pass starts with the filter state the loop has when it repeats.
  boostAbove(y, rate / 2, gain);
  const s48 = bweLength(start, rate);
  const e48 = bweLength(end, rate);
  const out = new Float32Array(total);
  out.set(y.subarray(0, s48));
  // The second pass of the body: left context is the body's own end, as when the loop repeats.
  out.set(y.subarray(e48, e48 + (e48 - s48)), s48);
  // After the loop end only a one-shot read reaches; it keeps the plain upsample.
  if (e48 < total) out.set(linearResample(x, total).subarray(e48), e48);
  limitPeak(out);
  return out;
}
