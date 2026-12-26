/**
 * The sample editor's effects with a tail: reverb, convolution and delay. Each one only renders its wet
 * signal; applyTailEffect lays the tail (into the loop, or onto a grown sample) and mixes.
 *
 * After MilkyTracker's tool_reverb, tool_convolution and tool_delay (SampleEditor.cpp, fx/Convolver.cpp,
 * Leon van Kammen, GPL-3-or-later); written new.
 */
import { applyTailEffect, type LoopRegion } from './loopTail';
import { fft, ifft } from './SpectralFilter';
import { biquad, filter } from './enhancePreview';
import { softDriveK } from './saturationCurve';
import { WaveformProcessor } from './WaveformProcessor';

/** What the effect works on: the selection or the whole sample, and the active loop. */
export interface EffectScope {
  start: number;
  end: number;
  loop: LoopRegion | null;
}

/** Full linear convolution, length x + h - 1. */
export function convolve(x: Float32Array, h: Float32Array): Float32Array {
  const length = x.length + h.length - 1;
  let size = 1;
  while (size < length) size <<= 1;
  const spectrum = (v: Float32Array) => {
    const re = new Float32Array(size), im = new Float32Array(size);
    re.set(v);
    fft(re, im);
    return { re, im };
  };
  const a = spectrum(x), b = spectrum(h);
  for (let i = 0; i < size; i++) {
    const re = a.re[i] * b.re[i] - a.im[i] * b.im[i];
    a.im[i] = a.re[i] * b.im[i] + a.im[i] * b.re[i];
    a.re[i] = re;
  }
  ifft(a.re, a.im);
  return a.re.slice(0, length);
}

export type ReverbOptions = {
  /** 0-100 % */
  mix: number;
  /** Time the ring takes to fall by 60 dB, and the length of the tail. */
  decayMs: number;
};

/** Noise under an exponential decay; seeded, so the same settings give the same sound. */
export function reverbImpulse(frames: number, channel: number): Float32Array {
  let seed = 0x6d2b79f5 + channel; // another seed per channel: a stereo sample gets a wide tail
  return Float32Array.from({ length: Math.max(1, frames) }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 0x80000000 - 1) * Math.exp((-6.9 * i) / frames);
  });
}

export function reverbSample(buffer: AudioBuffer, scope: EffectScope, o: ReverbOptions): AudioBuffer {
  const frames = Math.round((o.decayMs * buffer.sampleRate) / 1000);
  return applyTailEffect(buffer, { ...scope, mix: o.mix / 100, matchPeak: true }, (x, c) => convolve(x, reverbImpulse(frames, c)));
}

export type ConvolutionOptions = {
  /** 0-100 % */
  mix: number;
  /** How much of the impulse is used, 1-100 %. */
  length: number;
};

/** shortcut: impulses stop at 10 s to bound the FFT, raise it when somebody needs a longer room. */
const MAX_IMPULSE_SECONDS = 10;

export function convolveSample(buffer: AudioBuffer, scope: EffectScope, impulse: AudioBuffer, o: ConvolutionOptions): AudioBuffer {
  const imp = impulse.sampleRate === buffer.sampleRate ? impulse : WaveformProcessor.resample(impulse, buffer.sampleRate);
  const wanted = Math.min(imp.length * (o.length / 100), MAX_IMPULSE_SECONDS * buffer.sampleRate);
  const frames = Math.max(1, Math.round(wanted));
  // A shortened impulse ends in a 5 ms fade, or the cut would click after every sound.
  const fade = frames < imp.length ? Math.min(frames, Math.round(buffer.sampleRate * 0.005)) : 0;
  return applyTailEffect(buffer, { ...scope, mix: o.mix / 100, matchPeak: true }, (x, c) => {
    const h = imp.getChannelData(Math.min(c, imp.numberOfChannels - 1)).slice(0, frames);
    for (let i = 1; i <= fade; i++) h[frames - i] *= i / fade;
    return convolve(x, h);
  });
}

export type DelayOptions = {
  /** 0-100 % */
  mix: number;
  delayMs: number;
  echoes: number;
  /** Level of each echo against the one before, 0-100 %. */
  feedback: number;
  /** Largest pitch swing of the echoes, in cents. */
  detune: number;
  /** Band-pass centre; at or below BAND_PASS_OFF the filter is out. */
  bandPassHz: number;
  /** 0-100 % */
  saturation: number;
};

export const BAND_PASS_OFF = 20;

/**
 * The echoes of `x`. Every echo is exactly as long as `x`, starts on its first frame and ends on its last
 * (the detune is a swing with whole periods, the saturation works before the echoes overlap): folded into a
 * loop, the end of an echo then meets its own start, and only the loop's own seam is left.
 */
function echoes(x: Float32Array, sampleRate: number, o: DelayOptions): Float32Array {
  const delay = Math.max(1, Math.round((o.delayMs * sampleRate) / 1000));
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  let src = x;
  if (o.saturation > 0 && peak > 0) {
    const k = softDriveK(o.saturation), norm = peak / Math.tanh(k);
    src = x.map((v) => Math.tanh((v / peak) * k) * norm);
  }
  const swing = (2 * Math.PI * Math.max(1, Math.round((x.length / sampleRate) * 0.8))) / x.length;
  const depth = (2 ** (o.detune / 1200) - 1) / swing;
  const ring = o.bandPassHz > BAND_PASS_OFF ? Math.ceil((4 * sampleRate) / o.bandPassHz) : 0;
  const wet = new Float32Array(x.length + o.echoes * delay + ring);
  for (let n = 1; n <= o.echoes; n++) {
    const gain = (o.feedback / 100) ** (n - 1), d = n % 2 ? depth : -depth;
    for (let i = 0; i < x.length; i++) {
      const p = Math.max(0, Math.min(x.length - 1, i + d * Math.sin(swing * i)));
      const j = Math.floor(p), next = src[Math.min(j + 1, x.length - 1)];
      wet[n * delay + i] += gain * (src[j] + (next - src[j]) * (p - j));
    }
  }
  return ring ? filter(wet, biquad('bandpass', o.bandPassHz, sampleRate, 0.707)) : wet;
}

export function delaySample(buffer: AudioBuffer, scope: EffectScope, o: DelayOptions): AudioBuffer {
  return applyTailEffect(buffer, { ...scope, mix: o.mix / 100 }, (x) => echoes(x, buffer.sampleRate, o));
}
