/** The sample editor's effects without a tail, measured on audio: each test fails without its effect. */
import { describe, it, expect, vi } from 'vitest';

class NodeAudioBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number; private d: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
    this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
    this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return this.d[c]; }
}
vi.stubGlobal('AudioBuffer', NodeAudioBuffer);

import {
  amplitudeModulate, compress, equalise, exciter, flanger, frequencyModulate, grainStretch, mixPaste, phaseModulate, replaceRegion,
  saturate, selectiveEqualise, sweptFilter, vocode, EQUALISER_10_BANDS,
} from '../sampleEffects';
import { fft } from '../SpectralFilter';
import { SAMPLE_EFFECTS, type SampleEffect } from '@components/instruments/sampleEffectKnobs';

const RATE = 32000, N = 8192;
const tone = (hz: number, amp = 0.5, n = N) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
const add = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]);
const peak = (x: ArrayLike<number>, from = 0, to = x.length) => { let p = 0; for (let i = from; i < to; i++) p = Math.max(p, Math.abs(x[i])); return p; };
/** Level of `hz` in x (N must be a power of two; hz on a bin). */
const level = (x: Float32Array, hz: number) => {
  const re = Float32Array.from(x.subarray(0, N)), im = new Float32Array(N);
  fft(re, im);
  const bin = Math.round((hz * N) / RATE);
  return (2 * Math.hypot(re[bin], im[bin])) / N;
};
const bin = (k: number) => (k * RATE) / N; // a frequency exactly on bin k
const make = (...channels: Float32Array[]): AudioBuffer => {
  const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: RATE });
  channels.forEach((c, i) => b.getChannelData(i).set(c));
  return b;
};
const defaults = (e: SampleEffect) => Object.fromEntries(Object.entries(e.knobs).map(([k, v]) => [k, v.defaultValue]));

describe('compressor', () => {
  it('brings a quiet passage up towards the loud one and keeps the peak', () => {
    const x = Float32Array.from({ length: N }, (_, i) => (i < N / 2 ? 0.8 : 0.1) * Math.sin((2 * Math.PI * 500 * i) / RATE));
    const y = compress(x, 0.5);
    expect(peak(y, 0, N / 2)).toBeCloseTo(0.8, 2);
    expect(peak(y, N / 2 + 100)).toBeCloseTo(0.2, 2); // 0.1 / threshold
    expect(compress(x, 1)).toEqual(x);
  });
});

describe('saturation', () => {
  it('adds the third harmonic to a pure tone, more with more Harmonics', () => {
    const f = bin(64), x = tone(f);
    const o = { harmonics: 1, bandPass: 0, compand: 0, mix: 100, volume: 100 };
    expect(level(x, 3 * f)).toBeLessThan(1e-4);
    const soft = level(saturate(x, RATE, o), 3 * f), hard = level(saturate(x, RATE, { ...o, harmonics: 40 }), 3 * f);
    expect(soft).toBeGreaterThan(0.005);
    expect(hard).toBeGreaterThan(soft * 3);
  });
  it('Dry / Wet at 0 leaves the sample alone and Volume scales it', () => {
    const x = tone(bin(64));
    const y = saturate(x, RATE, { harmonics: 50, bandPass: 0, compand: 100, mix: 0, volume: 50 });
    expect(peak(y)).toBeCloseTo(0.25, 3);
    expect(level(y, 3 * bin(64))).toBeLessThan(1e-4);
  });
});

describe('swept filter', () => {
  const low = bin(32), high = bin(1500); // 125 Hz and 5.9 kHz
  it('standing still, removes what lies above Low Pass and below High Pass', () => {
    const x = add(tone(low, 0.3), add(tone(bin(256), 0.3), tone(high, 0.3)));
    const y = sweptFilter(x, RATE, { highPass: 500, lowPass: 2000, resonance: 0, sweep: 0, volume: 100 });
    expect(level(y, bin(256))).toBeGreaterThan(0.25);
    expect(level(y, low)).toBeLessThan(0.03);
    expect(level(y, high)).toBeLessThan(0.05);
  });
  it('low-pass sweep: the high tone is shut out at the start and let through at the end', () => {
    const y = sweptFilter(tone(high, 0.5), RATE, { highPass: 100, lowPass: 14000, resonance: 0, sweep: 1, volume: 100 });
    expect(peak(y, 200, 1000)).toBeLessThan(0.02);
    expect(peak(y, N - 500)).toBeGreaterThan(0.4);
  });
  it('notch sweep: the tone dips where the notch passes it', () => {
    const y = sweptFilter(tone(high, 0.5), RATE, { highPass: 100, lowPass: 14000, resonance: 0, sweep: 3, volume: 100 });
    let quietest = 1, at = 0;
    for (let i = 500; i < N - 256; i += 64) { const p = peak(y, i, i + 256); if (p < quietest) { quietest = p; at = i; } }
    expect(quietest).toBeLessThan(0.15);
    expect(peak(y, 0, 500)).toBeGreaterThan(0.4);
    // 5.9 kHz lies log(5859/100)/log(140) = 82% of the way from 100 Hz to 14 kHz
    expect(at / N).toBeGreaterThan(0.72);
    expect(at / N).toBeLessThan(0.92);
  });
});

describe('exciter', () => {
  it('raises the highs and leaves a low tone alone', () => {
    const lowOnly = tone(bin(32)), bright = add(tone(bin(32), 0.3), add(tone(bin(2048), 0.1), add(tone(bin(1500), 0.1), tone(bin(2600), 0.1))));
    const o = { frequency: 4000, smear: 20, phase: 0, mix: 100 };
    const y = exciter(bright, RATE, o, 0);
    const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    const highs = (x: Float32Array) => rms(x.map((v, i) => v - 0.3 * Math.sin((2 * Math.PI * bin(32) * i) / RATE)));
    expect(highs(y)).toBeGreaterThan(highs(bright) * 1.2);
    const dull = exciter(lowOnly, RATE, { ...o, mix: 0 }, 0);
    expect(peak(dull.map((v, i) => v - lowOnly[i]))).toBe(0);
  });
});

describe('grain stretch', () => {
  it('stretch 1 gives the sound back, stretch 3 is three times as long with every grain three times', () => {
    const x = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i * 0.05) * (i / 4000));
    const same = grainStretch(x, 200, 1);
    expect(same.length).toBe(4000);
    expect(peak(same.map((v, i) => v - x[i]))).toBeLessThan(1e-5);
    const long = grainStretch(x, 200, 3);
    expect(long.length).toBe(12000);
    // the sound rises over its length: the stretched one reaches the same level three times later
    expect(peak(long, 5900, 6100)).toBeCloseTo(peak(x, 1900, 2100), 1);
    expect(peak(long, 11700)).toBeCloseTo(peak(x, 3800), 1);
  });
});

describe('equaliser', () => {
  it('lifts and cuts the chosen band only; all gains at zero change nothing', () => {
    const x = add(tone(bin(256), 0.2), tone(bin(2048), 0.2)); // 1 kHz and 8 kHz
    const flat = equalise(x, RATE, EQUALISER_10_BANDS, EQUALISER_10_BANDS.map(() => 0), 1.4);
    expect(flat).toEqual(x);
    const y = equalise(x, RATE, EQUALISER_10_BANDS, EQUALISER_10_BANDS.map((f) => (f === 1000 ? 12 : f === 8000 ? -12 : 0)), 1.4);
    expect(level(y, bin(256)) / 0.2).toBeGreaterThan(3.3); // +12 dB is 3.98
    expect(level(y, bin(2048)) / 0.2).toBeLessThan(0.4);  // -12 dB is 0.25
  });
});

describe('clipboard as modulator', () => {
  const x = tone(bin(256)), lfo = tone(bin(16), 1);
  it('amplitude modulation makes the two side tones of ring modulation', () => {
    const y = amplitudeModulate(x, lfo, 1);
    expect(level(y, bin(256))).toBeLessThan(0.01);
    expect(level(y, bin(272))).toBeCloseTo(0.25, 2);
    expect(level(y, bin(240))).toBeCloseTo(0.25, 2);
    expect(amplitudeModulate(x, lfo, 0)).toEqual(x);
  });
  it('frequency and phase modulation spread a tone into side tones; depth 0 changes nothing', () => {
    for (const fx of [frequencyModulate, (a: Float32Array, m: Float32Array, d: number) => phaseModulate(a, m, d * 40)]) {
      const y = fx(x, lfo, 0.2);
      expect(level(y, bin(272)) + level(y, bin(240))).toBeGreaterThan(0.1);
      expect(peak(fx(x, lfo, 0).map((v, i) => v - x[i]))).toBeLessThan(1e-5);
    }
  });
  it('flanger: the level of a steady tone moves with the clipboard', () => {
    const y = flanger(x, tone(bin(1), 1), 32, 1); // one slow cycle moves the delay 0..32 frames = one period of the tone
    const levels = Array.from({ length: 14 }, (_, k) => peak(y, 512 * (k + 1), 512 * (k + 1) + 128));
    expect(Math.max(...levels)).toBeGreaterThan(0.9);
    expect(Math.min(...levels)).toBeLessThan(0.2);
  });
  it('vocoder: the carrier sounds only while the clipboard does, and only in the bands it has', () => {
    const carrier = add(tone(bin(40), 0.3), tone(bin(1024), 0.3)); // 156 Hz and 4 kHz
    const voice = tone(bin(40), 0.8).map((v, i) => (i < N / 2 ? v : 0)); // low only, first half only
    const y = vocode(carrier, voice, RATE, { envelope: 1, swap: 0, highBand: 0, q: 5, volume: 100 });
    expect(peak(y, 1000, N / 2)).toBeGreaterThan(0.2);
    expect(peak(y, N / 2 + 2000)).toBeLessThan(0.01);
    expect(level(y, bin(1024))).toBeLessThan(level(y, bin(40)) * 0.1);
  });
  it('selective equaliser gives the sample the tone colour of the clipboard', () => {
    const y = selectiveEqualise(add(tone(bin(32), 0.3), tone(bin(1024), 0.3)), tone(bin(32)), RATE, 1);
    expect(level(y, bin(1024))).toBeLessThan(level(y, bin(32)) * 0.1);
  });
  it('mix paste: stretched reaches the end once, repeated starts over', () => {
    const silent = new Float32Array(1000), ramp = Float32Array.from({ length: 100 }, (_, i) => i / 100);
    const stretched = mixPaste(silent, ramp, 'stretch', 1), wrapped = mixPaste(silent, ramp, 'wrap', 1);
    expect(stretched[500]).toBeCloseTo(0.495, 2);
    expect(stretched[999]).toBeCloseTo(0.99, 5);
    expect(wrapped[150]).toBeCloseTo(0.5, 5);
    expect(wrapped[999]).toBeCloseTo(0.99, 5);
  });
});

describe('every effect of the toolbar', () => {
  const sample = add(tone(bin(64), 0.3), tone(bin(1024), 0.2)), clip = make(tone(bin(8), 0.9, 2000));
  it.each(Object.entries(SAMPLE_EFFECTS))('%s changes only the selection and keeps what lies outside', (id, e: SampleEffect) => {
    const before = make(sample, sample);
    const values = { ...defaults(e), ...(id.startsWith('equaliser') ? { band1000: 12 } : {}) };
    const out = e.run(before, { start: 2000, end: 6000, loop: null }, values, clip);
    const y = out.getChannelData(1);
    expect(Array.from(y.subarray(0, 2000))).toEqual(Array.from(sample.subarray(0, 2000)));
    if (id !== 'reverb' && id !== 'delay') { // those two lay a tail past the selection
      const grown = out.length - N;
      expect(Array.from(y.subarray(6000 + grown))).toEqual(Array.from(sample.subarray(6000)));
    }
    expect(peak(y.subarray(2000, 6000).map((v, i) => v - sample[2000 + i]))).toBeGreaterThan(0.01);
    expect(y.every(Number.isFinite)).toBe(true);
    expect(peak(y)).toBeLessThanOrEqual(1);
  });
  it('8-bit data stays 8-bit', () => {
    const eight = sample.map((v) => Math.round(v * 128) / 128);
    const y = replaceRegion(make(eight), { start: 0, end: N, loop: null }, (x) => saturate(x, RATE, { harmonics: 30, bandPass: 0, compand: 0, mix: 100, volume: 100 })).getChannelData(0);
    expect(y.every((v) => Number.isInteger(v * 128))).toBe(true);
  });
});
