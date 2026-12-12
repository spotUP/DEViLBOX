/**
 * Bandwidth extension: HiFi-GAN-BWE model 05 (MIT, brentspell/hifi-gan-bwe) regrows the band above a
 * sample's original Nyquist. Output is always 48 kHz, same duration as the input.
 *
 * The ONNX graph (public/models/enhancement/hifi-gan-bwe-05.onnx) already holds the receptive-field
 * padding (6560 samples each side) and the final tanh. Its own pre-processing is LINEAR interpolation
 * from the native rate to 48 kHz (PyTorch interpolate, mode linear, align_corners false), so the model
 * must see the native-rate signal, never one the AudioContext already resampled. Here it gets a
 * band-limited (sinc) upsample instead: the linear one's mirror images were nearly all of its "regrown"
 * band, inharmonic on tonal samples. The band above the native Nyquist comes from regrowAbove.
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

/** 4th-order Butterworth highpass at `cutoff` Hz of a 48 kHz signal, as a new array. */
function highpass(y: Float32Array, cutoff: number): Float32Array {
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
  return hp;
}

const energy = (y: Float32Array) => y.reduce((e, v) => e + v * v, 0);

/**
 * Add (gain - 1) times a harmonic band above `cutoff` to `y` (48 kHz), in place. The model regrows almost
 * nothing above the native Nyquist from a band-limited input (bell sample: -60 dB); what it passed through
 * from its linear-interpolation input were images mirrored about that Nyquist, which sit between the
 * harmonics whenever rate / f0 is not an integer and sounded metallic once boosted (2026-12-12). The
 * full-wave rectified band-limited signal `x48` has only sum and difference products of its partials:
 * harmonics of a tonal note, broadband for a drum. Its band above `cutoff` (8th-order highpass) is
 * scaled to the energy of the octave below `cutoff`, so it follows the sample's own top end and envelope.
 */
export function regrowAbove(y: Float32Array, x48: Float32Array, cutoff: number, gain: number): void {
  if (gain === 1 || cutoff >= 0.45 * BWE_RATE) return;
  const band = highpass(highpass(x48.map(Math.abs), cutoff), cutoff);
  const top = energy(highpass(x48, cutoff / 2)), e = energy(band);
  if (!(e > 0)) return;
  const k = (gain - 1) * Math.sqrt(top / e) * REGROWN_LEVEL;
  for (let i = 0; i < y.length; i++) y[i] += k * band[i];
}
/** Regrown band level against the octave below the native Nyquist, before the strength gain. 0.25: enhancedModIsBrighter.test.ts -19.8 dB above 8 kHz vs -22.8 original. */
const REGROWN_LEVEL = 0.25;

/**
 * Keep the band below the native Nyquist exactly as the band-limited input `x48`, in place: only the
 * model's change above `cutoff` (8th-order highpass) stays. The model lowered that band by 0.3-2 dB
 * (output peak about 0.85, its final tanh) and the old peak normalisation then scaled whole samples down by up to 6 dB
 * once the regrown band pushed the peak over 1, so the enhanced song played thinner (2026-12-12,
 * a sleep so deep: jstbass5 -1.7 dB at 150-500 Hz, jsthatbdrum1 -3.1 dB below 150 Hz).
 */
export function keepInBand(y: Float32Array, x48: Float32Array, cutoff: number): void {
  if (cutoff >= 0.45 * BWE_RATE) return;
  const change = highpass(highpass(y.map((v, i) => v - x48[i]), cutoff), cutoff);
  for (let i = 0; i < y.length; i++) y[i] = x48[i] + change[i];
}

/**
 * Clip to +-1 so the 8-bit chip copy and the 16-bit WAV hold it. Only peaks clip (sinc overshoot of a
 * full-scale 8-bit sample, the regrown band on top); scaling the whole sample down lost its level.
 */
function clipPeak(y: Float32Array): void {
  for (let i = 0; i < y.length; i++) y[i] = Math.max(-1, Math.min(1, y[i]));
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

/**
 * Band-limited resample to `outLength` samples (Blackman-windowed sinc, 32 taps a side), sample centres
 * aligned as linearResample. Upsampling only: no images above the native Nyquist reach the model.
 * `scale` is input frames per output frame; passing the rate ratio keeps a prefix identical whatever the
 * total length (the loop render resamples a longer copy than the plain one).
 */
export function sincResample(x: Float32Array, outLength: number, scale = x.length / outLength): Float32Array {
  const n = x.length, W = 32, fc = 0.98;
  const out = new Float32Array(outLength);
  if (n === 0) return out;
  for (let i = 0; i < outLength; i++) {
    const t = (i + 0.5) * scale - 0.5, c = Math.floor(t);
    let v = 0;
    for (let k = Math.max(0, c - W + 1); k <= Math.min(n - 1, c + W); k++) {
      const d = t - k, w = 0.42 + 0.5 * Math.cos((Math.PI * d) / W) + 0.08 * Math.cos((2 * Math.PI * d) / W);
      v += x[k] * w * (d === 0 ? fc : Math.sin(Math.PI * fc * d) / (Math.PI * d));
    }
    out[i] = v;
  }
  return out;
}

/** Linear above 48 kHz (the sinc kernel is not widened for downsampling), band-limited below. */
const upsample = (x: Float32Array, rate: number, outLength: number) =>
  rate >= BWE_RATE ? linearResample(x, outLength) : sincResample(x, outLength, rate / BWE_RATE);

/** Run the model over a 48 kHz signal in chunks, each with BWE_CONTEXT of real context per side. */
export async function runBwe(
  ort: Ort, session: OrtSession, x48: Float32Array, onProgress?: (done: number, total: number) => void,
): Promise<Float32Array<ArrayBuffer>> {
  const n = x48.length;
  const out = new Float32Array(n);
  const chunks = Math.ceil(n / CHUNK);
  onProgress?.(0, chunks);
  for (let s = 0; s < n; s += CHUNK) {
    const e = Math.min(n, s + CHUNK);
    const a = Math.max(0, s - BWE_CONTEXT);
    const b = Math.min(n, e + BWE_CONTEXT);
    const input = new ort.Tensor('float32', x48.slice(a, b), [1, 1, b - a]);
    const result = await session.run({ [session.inputNames[0]]: input });
    const y = result[session.outputNames[0]].data as Float32Array;
    out.set(y.subarray(s - a, e - a), s);
    onProgress?.(s / CHUNK + 1, chunks);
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
  onProgress?: (done: number, total: number) => void,
): Promise<Float32Array<ArrayBuffer>> {
  const total = bweLength(x.length, rate);
  if (!loop || !(loop.start >= 0 && loop.end > loop.start && loop.end <= x.length)) {
    const x48 = upsample(x, rate, total);
    const y = await runBwe(ort, session, x48, onProgress);
    keepInBand(y, x48, rate / 2);
    regrowAbove(y, x48, rate / 2, gain);
    clipPeak(y);
    return y;
  }
  const { start, end } = loop;
  const body = x.subarray(start, end);
  // One copy to keep plus enough copies after it to cover the right-hand context.
  const copies = 1 + Math.ceil((BWE_CONTEXT * rate) / BWE_RATE / body.length);
  const ext = new Float32Array(end + copies * body.length);
  ext.set(x.subarray(0, end));
  for (let c = 0; c < copies; c++) ext.set(body, end + c * body.length);
  const x48 = upsample(ext, rate, bweLength(ext.length, rate));
  const y = await runBwe(ort, session, x48, onProgress);
  // Filtered before slicing: the body's second pass starts with the filter state the loop has when it repeats.
  keepInBand(y, x48, rate / 2);
  regrowAbove(y, x48, rate / 2, gain);
  const s48 = bweLength(start, rate);
  const e48 = bweLength(end, rate);
  const out = new Float32Array(total);
  out.set(y.subarray(0, s48));
  // The second pass of the body: left context is the body's own end, as when the loop repeats.
  out.set(y.subarray(e48, e48 + (e48 - s48)), s48);
  // After the loop end only a one-shot read reaches; it keeps the plain upsample.
  if (e48 < total) out.set(upsample(x, rate, total).subarray(e48), e48);
  clipPeak(out);
  return out;
}
