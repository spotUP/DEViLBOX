/** The sample editor's effects with a tail, measured on audio: the loop seam, the length and what stays untouched. */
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

import { applyTailEffect, foldLoop, layTail, seamlessCycle, JOIN_SECONDS, type LoopRegion } from '../loopTail';
import { convolve, convolveSample, delaySample, reverbSample, BAND_PASS_OFF, type DelayOptions } from '../tailEffects';
import { is8BitData, seamError } from '../loopFit';
import { fft, ifft } from '../SpectralFilter';
import { renderAdditiveSample, DEFAULT_ADDITIVE_SAMPLE } from '../renderAdditiveSample';

const RATE = 8000;
const make = (...channels: ArrayLike<number>[]): AudioBuffer => {
  const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: RATE });
  channels.forEach((c, i) => b.getChannelData(i).set(c));
  return b;
};
const tone = (n: number, hz: number, amp = 0.6) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
const peak = (x: ArrayLike<number>) => Array.from(x).reduce((p, v) => Math.max(p, Math.abs(v)), 0);
/** Largest frame-to-frame step inside [a, b): what the material itself does. */
const maxStep = (x: Float32Array, a: number, b: number) => { let m = 0; for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
/** The step the ear gets when the loop repeats. */
const wrapStep = (x: Float32Array, l: LoopRegion) => Math.abs(x[l.start] - x[l.end - 1]);
/** Seam of the loop alone: seamError reads the frame after the end, which is not what plays there. */
const seam = (x: Float32Array, l: LoopRegion) => seamError(x.slice(0, l.end), l.start, l.end).jump;
/** Two passes of a ping-pong loop as they play. */
const unroll = (x: Float32Array, l: LoopRegion) => {
  const out: number[] = [];
  for (let k = 0; k < 2; k++) {
    for (let i = l.start; i < l.end; i++) out.push(x[i]);
    for (let i = l.end - 2; i > l.start; i--) out.push(x[i]);
  }
  return Float32Array.from(out);
};

// 200 Hz at 8000 Hz: 40 frames a cycle. The loop holds whole cycles, so its dry seam is clean.
const N = 4000;
const FORWARD: LoopRegion = { start: 1200, end: 3200, pingPong: false };
const PING: LoopRegion = { ...FORWARD, pingPong: true };
const WHOLE = { start: 0, end: N };
const DELAY: DelayOptions = { mix: 50, delayMs: 37, echoes: 6, feedback: 80, detune: 0, bandPassHz: BAND_PASS_OFF, saturation: 0 };

describe('layTail', () => {
  const zero = new Float32Array(6);
  const wet = Float32Array.from([1, 2, 3, 4, 5, 6, 7]);
  it('wraps, reflects and grows', () => {
    const r = { start: 2, end: 6 };
    expect([...layTail(zero, wet, 2, r, 'wrap')]).toEqual([0, 0, 1 + 5, 2 + 6, 3 + 7, 4]);
    // frame 5, then back over 5, 4, 3
    expect([...layTail(zero, wet, 2, r, 'reflect')]).toEqual([0, 0, 1, 2 + 7, 3 + 6, 4 + 5]);
    expect([...layTail(zero, wet, 2, r, 'grow')]).toEqual([0, 0, 1, 2, 3, 4, 5, 6, 7]);
  });
  it('keeps every frame of a tail many times longer than the region, down to one frame', () => {
    const long = new Float32Array(1000).fill(1);
    for (const len of [1, 2, 5]) for (const mode of ['wrap', 'reflect'] as const) {
      const out = layTail(new Float32Array(len), long, 0, { start: 0, end: len }, mode);
      expect(out.reduce((a, b) => a + b, 0)).toBe(1000);
    }
  });
});

describe('fft and convolve', () => {
  it('convolves like the direct sum', () => {
    const x = tone(300, 440), h = Float32Array.from({ length: 70 }, (_, i) => Math.cos(i * i) / (i + 1));
    const y = convolve(x, h);
    expect(y.length).toBe(369);
    for (const i of [0, 5, 69, 150, 299, 320, 368]) {
      let want = 0;
      for (let k = 0; k < h.length; k++) want += h[k] * (x[i - k] ?? 0);
      expect(y[i]).toBeCloseTo(want, 4);
    }
  });
  it('returns to its input when the size changes between calls (cached table)', () => {
    for (const n of [8, 64, 8, 1024]) {
      const re = Float32Array.from({ length: n }, (_, i) => Math.sin(i * 1.7)), im = new Float32Array(n), want = re.slice();
      fft(re, im); ifft(re, im);
      re.forEach((v, i) => expect(v).toBeCloseTo(want[i], 5));
    }
  });
});

describe('an effect with a tail on a looped sample', () => {
  const src = tone(N, 200);
  const impulse = make(Float32Array.from({ length: 1500 }, (_, i) => Math.sin(i * i * 0.37) * Math.exp(-i / 300)));
  const effects: Record<string, (b: AudioBuffer, loop: LoopRegion | null, region?: { start: number; end: number }) => AudioBuffer> = {
    reverb: (b, loop, r = WHOLE) => reverbSample(b, { ...r, loop }, { mix: 60, decayMs: 700 }),
    convolution: (b, loop, r = WHOLE) => convolveSample(b, { ...r, loop }, impulse, { mix: 60, length: 100 }),
    delay: (b, loop, r = WHOLE) => delaySample(b, { ...r, loop }, DELAY),
    'delay with detune, band-pass and saturation': (b, loop, r = WHOLE) => delaySample(b, { ...r, loop }, { ...DELAY, detune: 40, bandPassHz: 900, saturation: 70 }),
  };

  for (const [name, run] of Object.entries(effects)) {
    it(`${name}: a forward loop keeps its clean seam, the length and the audio before the loop`, () => {
      const out = run(make(src), FORWARD);
      const x = out.getChannelData(0);
      expect(out.length).toBe(N);
      expect(seam(src, FORWARD)).toBeLessThan(0.02);
      expect(seam(x, FORWARD)).toBeLessThan(0.05);
      // The entry into the loop and the wrap are no larger than the steps of the audio itself.
      const own = maxStep(x, FORWARD.start, FORWARD.end);
      expect(wrapStep(x, FORWARD)).toBeLessThanOrEqual(own * 1.1);
      expect(Math.abs(x[FORWARD.start] - x[FORWARD.start - 1])).toBeLessThanOrEqual(own * 1.25);
    });

    it(`${name}: without a loop the sample grows and rings out`, () => {
      const out = run(make(src), null);
      expect(out.length).toBeGreaterThan(N + 1000);
      const x = out.getChannelData(0);
      expect(peak(x.subarray(N, N + 500))).toBeGreaterThan(0.01);
      expect(peak(x.subarray(out.length - 50))).toBeLessThan(peak(x) * 0.35);
      expect(peak(x)).toBeLessThanOrEqual(1);
    });

    it(`${name}: a ping-pong loop has no step at either turn`, () => {
      const out = run(make(src), PING);
      expect(out.length).toBe(N);
      const x = out.getChannelData(0), played = unroll(x, PING), len = PING.end - PING.start;
      const own = maxStep(x, PING.start + 1, PING.end - 1);
      for (const turn of [len - 1, 2 * len - 2]) expect(maxStep(played, turn - 2, turn + 3)).toBeLessThanOrEqual(own * 1.1);
      expect(peak(x.subarray(PING.start, PING.end))).toBeGreaterThan(0.1);
    });
  }

  it('a tail that is only cut at the loop end leaves the step the wrap removes', () => {
    const wet = (x: Float32Array) => convolve(x, impulse.getChannelData(0));
    const loopOnly = src.slice(FORWARD.start, FORWARD.end), full = { start: 0, end: loopOnly.length, pingPong: false };
    const cut = wet(loopOnly).slice(0, loopOnly.length);
    const wrapped = layTail(new Float32Array(loopOnly.length), wet(loopOnly), 0, full, 'wrap');
    // The wet signal is not brought to full scale here, so the seam is read against its peak.
    expect(seam(wrapped, full) / peak(wrapped)).toBeLessThan(0.05);
    expect(seam(cut, full) / peak(cut)).toBeGreaterThan(0.3);
  });

  it('leaves the audio before the loop as the effect without a loop makes it, but for the 5 ms join', () => {
    // Wet only through a unit-gain render: no peak match between the two runs.
    const h = impulse.getChannelData(0).map((v) => v * 0.05);
    const run = (loop: LoopRegion | null) => applyTailEffect(make(src), { ...WHOLE, loop, mix: 0.5 }, (x) => convolve(x, h)).getChannelData(0);
    const join = RATE * JOIN_SECONDS, plain = run(null);
    for (const loop of [FORWARD, PING]) {
      expect([...run(loop).subarray(0, loop.start - join)]).toEqual([...plain.subarray(0, loop.start - join)]);
    }
  });

  it('works on a selection: frames before it stay, and a selection before the loop leaves the loop alone', () => {
    const sel = { start: 400, end: 900 };
    for (const run of Object.values(effects)) {
      const x = run(make(src), FORWARD, sel).getChannelData(0);
      expect([...x.subarray(0, 400)]).toEqual([...src.subarray(0, 400)]);
      expect([...x.subarray(FORWARD.start)]).toEqual([...src.subarray(FORWARD.start)]);
      expect([...x.subarray(400, 900)]).not.toEqual([...src.subarray(400, 900)]);
      const grown = run(make(src), null, sel);
      expect(grown.length).toBeGreaterThanOrEqual(N);
      expect([...grown.getChannelData(0).subarray(0, 400)]).toEqual([...src.subarray(0, 400)]);
    }
  });

  it('keeps stereo apart and 8-bit data on the 8-bit grid', () => {
    const left = src.map((v) => Math.round(v * 128) / 128), right = new Float32Array(N);
    for (const run of Object.values(effects)) for (const loop of [FORWARD, null]) {
      const out = run(make(left, right), loop);
      expect(out.numberOfChannels).toBe(2);
      expect(is8BitData(out.getChannelData(0))).toBe(true);
      expect(peak(out.getChannelData(1))).toBe(0);
      expect(is8BitData(run(make(src), loop).getChannelData(0))).toBe(false);
    }
    const wide = effects.reverb(make(src, src), null);
    expect([...wide.getChannelData(0).subarray(N, N + 50)]).not.toEqual([...wide.getChannelData(1).subarray(N, N + 50)]);
  });

  it('a shorter impulse gives a shorter tail', () => {
    const out = convolveSample(make(src), { ...WHOLE, loop: null }, impulse, { mix: 50, length: 10 });
    expect(out.length).toBe(N + 150 - 1);
  });
});

describe('delay', () => {
  const click = new Float32Array(100);
  click[10] = 0.5;
  const scope = { start: 0, end: 100, loop: null };
  it('puts each echo at its time and level', () => {
    const x = delaySample(make(click), scope, { ...DELAY, mix: 50, delayMs: 100, echoes: 3, feedback: 50 }).getChannelData(0);
    expect(x.length).toBe(100 + 3 * 800);
    expect([810, 1610, 2410].map((i) => x[i] / x[810])).toEqual([1, 0.5, 0.25]);
  });
  it('band-pass removes what is far from its centre', () => {
    const low = tone(N, 100), wet = (hz: number) => peak(delaySample(make(low), { ...WHOLE, loop: null }, { ...DELAY, mix: 100, echoes: 1, bandPassHz: hz }).getChannelData(0).subarray(1500, 3500));
    expect(wet(100)).toBeGreaterThan(wet(3000) * 5);
  });
  it('detune moves the echo pitch and saturation adds harmonics', () => {
    const src = tone(N, 200);
    const wet = (o: Partial<DelayOptions>) => delaySample(make(src), { ...WHOLE, loop: null }, { ...DELAY, mix: 100, echoes: 1, ...o }).getChannelData(0);
    const bin = (x: Float32Array, hz: number) => { let a = 0, b = 0; for (let i = 800; i < 3200; i++) { a += x[i] * Math.cos((2 * Math.PI * hz * i) / RATE); b += x[i] * Math.sin((2 * Math.PI * hz * i) / RATE); } return Math.hypot(a, b); };
    expect(bin(wet({ detune: 100 }), 200)).toBeLessThan(bin(wet({}), 200) * 0.8);
    expect(bin(wet({ saturation: 100 }), 600)).toBeGreaterThan(bin(wet({}), 600) * 10 + 1);
  });
});

describe('foldLoop', () => {
  // 210 Hz: the region [500, 2500) does not hold whole cycles, so looping it as it is steps.
  const src = Float32Array.from(tone(N, 213), (v, i) => v * Math.exp(-i / 3000));
  const region: LoopRegion = { start: 500, end: 2500, pingPong: false };
  it('halves the region and the cross-fade closes the seam', () => {
    const { buffer, loop } = foldLoop(make(src, src), 500, 2500, true);
    expect(loop).toEqual({ start: 500, end: 1500, pingPong: false });
    expect(buffer.length).toBe(N - 1000);
    for (const c of [0, 1]) {
      const x = buffer.getChannelData(c);
      expect([...x.subarray(0, 500)]).toEqual([...src.subarray(0, 500)]);
      expect([...x.subarray(1500)]).toEqual([...src.subarray(2500)]);
      expect(wrapStep(src, region)).toBeGreaterThan(0.1);
      expect(wrapStep(x, loop)).toBeLessThanOrEqual(maxStep(src, 500, 2500) * 1.05);
      expect(seam(x, loop)).toBeLessThan(seam(src, region) / 2);
    }
  });
  it('plain fold is the mean of both halves, on the 8-bit grid for 8-bit data', () => {
    const x = foldLoop(make([0.5, 0.25, -0.5, 0.75]), 0, 4, false).buffer.getChannelData(0);
    expect([...x]).toEqual([0, 0.5]);
    const eight = src.map((v) => Math.round(v * 128) / 128);
    expect(is8BitData(foldLoop(make(eight), 500, 2500, true).buffer.getChannelData(0))).toBe(true);
  });
});

describe('render seamless', () => {
  const o = { ...DEFAULT_ADDITIVE_SAMPLE, pitchHz: 333.3, lengthMs: 250, decayMs: 400 };
  const whole = (x: Float32Array): LoopRegion => ({ start: 0, end: x.length, pingPong: false });
  it('the additive render loops without a step, decaying or held', () => {
    for (const decayMs of [400, 0]) {
      const before = renderAdditiveSample({ ...o, decayMs })!, after = renderAdditiveSample({ ...o, decayMs, seamless: true })!;
      expect(wrapStep(before, whole(before))).toBeGreaterThan(0.1);
      expect(seam(after, whole(after))).toBeLessThan(0.02);
      expect(wrapStep(after, whole(after))).toBeLessThanOrEqual(maxStep(after, 0, after.length));
      expect(Math.abs(after.length - before.length)).toBeLessThan(40);
      expect(peak(after)).toBeCloseTo(0.95, 5);
    }
  });
  it('a drawn saw glides back to its start and keeps the rest', () => {
    const saw = Array.from({ length: 64 }, (_, i) => i / 32 - 1), out = seamlessCycle(saw);
    expect(out.slice(0, 56)).toEqual(saw.slice(0, 56));
    expect(Math.abs(saw[63] - saw[0])).toBeGreaterThan(1.9);
    expect(Math.abs(out[63] - out[0])).toBeLessThan(0.25);
  });
});
