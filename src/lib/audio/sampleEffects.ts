/**
 * The sample editor's effects without a tail: compressor, saturation, swept filter, exciter, grain stretch,
 * equalisers, and the effects that take the clipboard as a second signal (amplitude, frequency and phase
 * modulation, flanger, vocoder, selective equaliser, mix paste stretched and wrapped).
 *
 * After MilkyTracker's sample tools (SampleEditor.cpp: tool_compressSample, tool_saturate, tool_filter,
 * tool_MTboostSample, tool_timestretch, tool_eqSample, tool_AMPasteSample, tool_FMPasteSample,
 * tool_PHPasteSample, tool_FLPasteSample, tool_vocodeSample, tool_mixPasteSample; Peter Barth and
 * Leon van Kammen, GPL-3-or-later). Written new from what each tool does; not a line-by-line port.
 */
import { biquad, filter } from './enhancePreview';
import { is8BitData } from './loopFit';
import { toGrid } from './loopTail';
import { convolve, reverbImpulse, type EffectScope } from './tailEffects';

export type ChannelEffect = (x: Float32Array, channel: number) => Float32Array;

/** Replace [start, end) of every channel by `fx` of it; the result may be longer. 8-bit data stays on its grid. */
export function replaceRegion(buffer: AudioBuffer, scope: EffectScope, fx: ChannelEffect): AudioBuffer {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const eightBit = channels.every(is8BitData);
  const parts = channels.map((x, c) => fx(x.slice(scope.start, scope.end), c));
  const length = Math.max(1, buffer.length - (scope.end - scope.start) + parts[0].length);
  const out = new AudioBuffer({ length, numberOfChannels: channels.length, sampleRate: buffer.sampleRate });
  channels.forEach((x, c) => {
    const o = out.getChannelData(c), y = parts[c];
    o.set(x.subarray(0, scope.start));
    for (let i = 0; i < y.length; i++) o[scope.start + i] = toGrid(y[i], eightBit);
    o.set(x.subarray(scope.end), scope.start + y.length);
  });
  return out;
}

const peakOf = (x: Float32Array): number => { let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); return p; };
const rmsOf = (x: Float32Array): number => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); };
/** Linear read between frames; silence outside. */
const read = (x: Float32Array, p: number): number => { const j = Math.floor(p), t = p - j; return (x[j] ?? 0) * (1 - t) + (x[j + 1] ?? 0) * t; };
/** The second signal, repeated to `length`: a short clipboard works as a repeating wave. */
const repeated = (m: Float32Array, length: number): Float32Array => Float32Array.from({ length }, (_, i) => m[i % m.length] ?? 0);
const bandPass = (x: Float32Array, hz: number, rate: number, q: number) => filter(x, biquad('bandpass', hz, rate, q));

/**
 * Compressor: every stretch between two zero crossings that peaks above `threshold` (0..1 of the sample's
 * peak) is scaled down to it, then the whole is brought back up to the old peak.
 */
export function compress(x: Float32Array, threshold: number): Float32Array {
  const limit = peakOf(x) * threshold;
  if (!limit) return x;
  const y = new Float32Array(x.length);
  for (let from = 0, i = 1; i <= x.length; i++) {
    if (i < x.length && (x[i] >= 0) === (x[from] >= 0)) continue;
    let p = 0;
    for (let j = from; j < i; j++) p = Math.max(p, Math.abs(x[j]));
    const gain = (p > limit ? limit / p : 1) / threshold;
    for (let j = from; j < i; j++) y[j] = x[j] * gain;
    from = i;
  }
  return y;
}

export type SaturateOptions = {
  /** 1-100: how far the sine fold-back is driven */
  harmonics: number;
  /** 0 = off, 1-100 = band-pass centre from 100 Hz to just under half the rate */
  bandPass: number;
  /** 0-150: tanh squash after the fold */
  compand: number;
  /** 0-100 % */
  mix: number;
  /** 0-1000 % */
  volume: number;
};

export function saturate(x: Float32Array, rate: number, o: SaturateOptions): Float32Array {
  const drive = (Math.PI / 2) * (1 + ((o.harmonics - 1) / 99) * 7);
  let wet: Float32Array = x.map((v) => Math.sin(v * drive));
  if (o.bandPass > 0) wet = bandPass(wet, 100 * Math.pow((rate * 0.45) / 100, o.bandPass / 100), rate, 0.7);
  if (o.compand > 0) { const k = 1 + o.compand / 25; wet = wet.map((v) => Math.tanh(v * k) / Math.tanh(k)); }
  const mix = o.mix / 100, volume = o.volume / 100;
  return x.map((d, i) => (d * (1 - mix) + wet[i] * mix) * volume);
}

export const SWEEP_KINDS = ['None', 'Low Pass', 'Band Pass', 'Notch'] as const;

export type SweptFilterOptions = {
  /** Hz */
  highPass: number;
  /** Hz */
  lowPass: number;
  /** 0-9 */
  resonance: number;
  /** index into SWEEP_KINDS */
  sweep: number;
  /** 0-1000 % */
  volume: number;
};

/**
 * High-pass then resonant low-pass. With a sweep, one resonant filter of the chosen kind moves from the
 * High Pass frequency up to the Low Pass frequency across the region. The output runs through sin() for grit.
 * State-variable filter in trapezoidal form (stable at any cutoff, so it can move every frame).
 */
export function sweptFilter(x: Float32Array, rate: number, o: SweptFilterOptions): Float32Array {
  const top = rate * 0.49;
  const lo = Math.min(Math.max(1, o.highPass), top), hi = Math.min(Math.max(1, o.lowPass), top);
  const damp = Math.SQRT2 - (o.resonance / 9) * 1.3;
  const sweep = Math.round(o.sweep);
  const stage = (input: Float32Array, k: number, hz: (i: number) => number, pick: (low: number, band: number, high: number) => number) => {
    const y = new Float32Array(input.length);
    let ic1 = 0, ic2 = 0;
    for (let i = 0; i < input.length; i++) {
      const g = Math.tan((Math.PI * hz(i)) / rate);
      const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
      const v3 = input[i] - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
      y[i] = pick(v2, v1, input[i] - k * v1 - v2);
    }
    return y;
  };
  let y: Float32Array;
  if (sweep === 0) {
    y = stage(stage(x, Math.SQRT2, () => lo, (_l, _b, high) => high), damp, () => hi, (low) => low);
  } else {
    const span = Math.max(1, x.length - 1);
    const moving = (i: number) => lo * Math.pow(hi / lo, i / span);
    y = stage(x, damp, moving, sweep === 1 ? (low) => low : sweep === 2 ? (_l, band) => band * damp : (low, _b, high) => low + high);
  }
  const volume = o.volume / 100;
  return y.map((v) => Math.sin(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, v * volume))));
}

export type ExciterOptions = {
  /** Hz: only what lies above is excited */
  frequency: number;
  /** 1-100: length of the noise smear, half a millisecond each */
  smear: number;
  /** 0-20 frames the excited signal comes late */
  phase: number;
  /** 0-100 % */
  mix: number;
};

/** The highs, plus their smear through a short noise reverb, laid back a few frames late. */
export function exciter(x: Float32Array, rate: number, o: ExciterOptions, channel: number): Float32Array {
  const high = filter(x, biquad('highpass', Math.min(o.frequency, rate * 0.45), rate, 0));
  const wet = convolve(high, reverbImpulse(Math.round((o.smear * rate) / 2000), channel));
  const wetPeak = peakOf(wet);
  const smear = wetPeak > 0 ? peakOf(high) / wetPeak : 0;
  const late = Math.round(o.phase), mix = o.mix / 100;
  // the highs themselves go in too: the smear alone has a random phase and could cancel them
  return x.map((d, i) => d + ((high[i - late] ?? 0) + (wet[i - late] ?? 0) * smear) * mix);
}

/**
 * Grain stretch, the sampler sound of the 1990s: the sound is cut into grains of `grain` frames that overlap
 * by half under a sine-squared window, and each grain is played `factor` times before the next one.
 */
export function grainStretch(x: Float32Array, grain: number, factor: number): Float32Array {
  const hop = Math.max(1, Math.round(grain) >> 1), size = hop * 2;
  const out = new Float32Array(Math.max(1, Math.round(x.length * factor)));
  for (let k = 0; k * hop < out.length; k++) {
    const src = Math.floor(k / factor) * hop;
    for (let i = 0; i < size && k * hop + i < out.length; i++) {
      // the first half grain has no neighbour to fade against
      const w = k === 0 && i < hop ? 1 : Math.sin((Math.PI * (i + 0.5)) / size) ** 2;
      out[k * hop + i] += (x[src + i] ?? 0) * w;
    }
  }
  return out;
}

export const EQUALISER_3_BANDS = [120, 1000, 8000];
export const EQUALISER_10_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/** Graphic equaliser: every band is a band-pass laid over the dry signal, so all gains at 0 dB change nothing. */
export function equalise(x: Float32Array, rate: number, bands: number[], gainsDb: number[], q: number): Float32Array {
  const y = Float32Array.from(x);
  bands.forEach((hz, b) => {
    const g = Math.pow(10, (gainsDb[b] ?? 0) / 20) - 1;
    if (!g) return;
    const band = bandPass(x, hz, rate, q);
    for (let i = 0; i < y.length; i++) y[i] += band[i] * g;
  });
  return y;
}

/** Ring modulation by the second signal; depth 0..1 blends from the plain sample. */
export function amplitudeModulate(x: Float32Array, m: Float32Array, depth: number): Float32Array {
  return x.map((v, i) => v * (1 - depth + depth * (m[i % m.length] ?? 0)));
}

/** The second signal speeds the read through the sample up and down; depth 1 = up to twice as fast or standing still. */
export function frequencyModulate(x: Float32Array, m: Float32Array, depth: number): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0, p = 0; i < x.length; i++) {
    y[i] = read(x, p);
    p = (p + 1 + depth * (m[i % m.length] ?? 0) + x.length) % x.length;
  }
  return y;
}

/** The second signal shifts the read position by up to `frames` either way. */
export function phaseModulate(x: Float32Array, m: Float32Array, frames: number): Float32Array {
  return x.map((_, i) => read(x, i + frames * (m[i % m.length] ?? 0)));
}

/** A copy delayed by 0..`frames`, the delay following the second signal, laid over the sample. */
export function flanger(x: Float32Array, m: Float32Array, frames: number, mix: number): Float32Array {
  return x.map((v, i) => v + mix * read(x, i - (frames * (1 + (m[i % m.length] ?? 0))) / 2));
}

export type VocoderOptions = {
  /** 1-9: how slowly a band's level falls, 5 ms each */
  envelope: number;
  /** above 0.5 the clipboard is the carrier and the sample shapes it */
  swap: number;
  /** 0-100: extra level of the top band (consonants) */
  highBand: number;
  /** 1-20: narrowness of the bands */
  q: number;
  /** 0-1000 % of the sample's old peak */
  volume: number;
};

export const VOCODER_BANDS = 8;

/** Eight bands: the level of each band of the modulator sets the level of the same band of the carrier. */
export function vocode(x: Float32Array, m: Float32Array, rate: number, o: VocoderOptions): Float32Array {
  const second = repeated(m, x.length);
  const [carrier, modulator] = o.swap > 0.5 ? [second, x] : [x, second];
  const top = Math.min(8000, rate * 0.4), fall = Math.exp(-1 / (rate * o.envelope * 0.005));
  const y = new Float32Array(x.length);
  for (let b = 0; b < VOCODER_BANDS; b++) {
    const hz = 150 * Math.pow(top / 150, b / (VOCODER_BANDS - 1));
    const c = bandPass(carrier, hz, rate, o.q), e = bandPass(modulator, hz, rate, o.q);
    const gain = b === VOCODER_BANDS - 1 ? 1 + o.highBand / 25 : 1;
    for (let i = 0, level = 0; i < y.length; i++) {
      level = Math.max(Math.abs(e[i]), level * fall);
      y[i] += c[i] * level * gain;
    }
  }
  const peak = peakOf(y);
  const gain = peak > 0 ? (peakOf(x) / peak) * (o.volume / 100) : 0;
  return y.map((v) => v * gain);
}

/** Ten-band equaliser set by the second signal: each band gets the level that band has there; amount 0..1. */
export function selectiveEqualise(x: Float32Array, m: Float32Array, rate: number, amount: number): Float32Array {
  const levels = EQUALISER_10_BANDS.map((hz) => rmsOf(bandPass(m, hz, rate, 1.4)));
  const loudest = Math.max(...levels);
  if (!loudest) return x;
  const wet = new Float32Array(x.length);
  EQUALISER_10_BANDS.forEach((hz, b) => {
    const band = bandPass(x, hz, rate, 1.4), g = levels[b] / loudest;
    for (let i = 0; i < wet.length; i++) wet[i] += band[i] * g;
  });
  const wetPeak = peakOf(wet);
  const gain = wetPeak > 0 ? peakOf(x) / wetPeak : 0;
  return x.map((v, i) => v * (1 - amount) + wet[i] * gain * amount);
}

/** Mix the second signal in: stretched to the region's length, or at its own pitch and repeated to fill it. */
export function mixPaste(x: Float32Array, m: Float32Array, kind: 'stretch' | 'wrap', level: number): Float32Array {
  const step = (m.length - 1) / Math.max(1, x.length - 1);
  return x.map((v, i) => v + level * (kind === 'stretch' ? read(m, i * step) : m[i % m.length] ?? 0));
}

/** Channel `c` of the clipboard, or its last channel for a mono clipboard on a stereo sample. */
export const secondSignal = (clip: AudioBuffer, c: number): Float32Array => clip.getChannelData(Math.min(c, clip.numberOfChannels - 1));
