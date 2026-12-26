/**
 * Loop-aware sample effects: an effect renders its wet signal longer than its input (the tail), and
 * layTail puts that tail where a listener hears it. A forward loop wraps it onto the loop region, a
 * ping-pong loop reflects it back from the loop end, and without a loop the sample grows.
 *
 * The idea (tail folded back into the loop) is MilkyTracker's: SampleEditor.cpp and fx/Convolver.cpp by
 * Peter Barth and Leon van Kammen, GPL-3-or-later. Written new here; MilkyTracker ignores the loop points.
 */
import { is8BitData } from './loopFit';

export type TailMode = 'grow' | 'wrap' | 'reflect';

export interface LoopRegion {
  start: number;
  end: number;
  pingPong: boolean;
}

/**
 * A copy of `base` with `wet` added from frame `at`. Frames past `region.end` wrap to the region start
 * ('wrap'), run back and forth through the region ('reflect'), or lengthen the result ('grow').
 */
export function layTail(base: Float32Array, wet: Float32Array, at: number, region: { start: number; end: number }, mode: TailMode): Float32Array {
  const { start, end } = region;
  const len = end - start;
  const turn = 2 * len; // both legs reach the end frames too: with one leg fewer there, each turn would step
  const out = new Float32Array(mode === 'grow' ? Math.max(base.length, at + wet.length) : base.length);
  out.set(base);
  for (let i = 0; i < wet.length; i++) {
    let p = at + i;
    if (mode !== 'grow' && p >= end) {
      const q = p - start;
      if (mode === 'wrap') p = start + (q % len);
      else { const r = q % turn; p = start + (r < len ? r : turn - 1 - r); }
    }
    out[p] += wet[i];
  }
  return out;
}

export interface TailEffectOptions {
  /** Frames the effect works on (selection or whole sample). */
  start: number;
  end: number;
  /** The active loop, or null when the sample does not loop. */
  loop: LoopRegion | null;
  /** 0 = dry only, 1 = wet only (an in-place effect). */
  mix: number;
  /** Bring the wet peak up to the input peak too; otherwise it is only ever turned down to it. */
  matchPeak?: boolean;
}

/** The wet signal of `input`: as long as it, or longer by the effect's tail. Must be linear past its first stage. */
export type WetRender = (input: Float32Array, channel: number) => Float32Array;

/** Length of the join between the plain effect and the loop's steady state. */
export const JOIN_SECONDS = 0.005;

const peakOf = (x: Float32Array, from = 0, to = x.length): number => {
  let p = 0;
  for (let i = from; i < to; i++) p = Math.max(p, Math.abs(x[i]));
  return p;
};

/**
 * Run `render` over [start, end) of every channel and lay the result back, tail included.
 *
 * With a loop, the loop is rendered from its own audio only and its tail folded into it: that is the
 * steady state the effect reaches while the loop repeats, so the wrap has no step. The audio outside the
 * loop gets the plain effect, and its ring stops at the loop start: laid into the loop it would sound
 * again on every pass. Only the wet signal of the last JOIN_SECONDS before the loop leans towards the loop's.
 * 8-bit data stays on the 8-bit grid.
 */
export function applyTailEffect(buffer: AudioBuffer, opts: TailEffectOptions, render: WetRender): AudioBuffer {
  const { start, end, loop, mix } = opts;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const wets = channels.map((x, c) => {
    const silent = new Float32Array(x.length);
    if (!loop) return layTail(silent, render(x.slice(start, end), c), start, { start, end }, 'grow');
    const needsPlain = start < loop.start || loop.end < x.length;
    const wet = needsPlain
      ? layTail(silent, render(x.slice(start, end), c), start, { start, end }, 'grow').slice(0, x.length)
      : silent;
    const a = Math.max(start, loop.start), b = Math.min(end, loop.end);
    const inLoop = a < b
      ? layTail(new Float32Array(x.length), render(x.slice(a, b), c), a, loop, loop.pingPong ? 'reflect' : 'wrap')
      : new Float32Array(x.length);
    wet.set(inLoop.subarray(loop.start, loop.end), loop.start);
    // A ring that stopped at the loop start must not come back after the loop.
    if (end <= loop.start) wet.fill(0, loop.end);
    // Join the two over the last frames before the loop: glide to the wet that comes before the loop start
    // while the loop repeats, or every note would click once on its way in.
    const join = Math.min(Math.round(buffer.sampleRate * JOIN_SECONDS), loop.start, loop.end - loop.start - 1);
    for (let i = 1; i <= join; i++) {
      const g = i / (join + 1);
      wet[loop.start - i] = wet[loop.start - i] * g + wet[loop.pingPong ? loop.start + i - 1 : loop.end - i] * (1 - g);
    }
    return wet;
  });

  const inPeak = Math.max(...channels.map((x) => peakOf(x, start, end)));
  const wetPeak = Math.max(...wets.map((w) => peakOf(w)));
  const match = wetPeak > 0 ? inPeak / wetPeak : 0;
  const wetGain = mix * (opts.matchPeak ? match : Math.min(1, match));

  const eightBit = channels.every(is8BitData);
  const out = new AudioBuffer({ length: wets[0].length, numberOfChannels: channels.length, sampleRate: buffer.sampleRate });
  channels.forEach((x, c) => {
    const o = out.getChannelData(c);
    for (let i = 0; i < o.length; i++) {
      const dry = (x[i] ?? 0) * (i >= start && i < end ? 1 - mix : 1);
      o[i] = toGrid(dry + wets[c][i] * wetGain, eightBit);
    }
  });
  return out;
}

/** Clamp to full scale, on the 8-bit grid when the source is 8-bit. */
export function toGrid(v: number, eightBit: boolean): number {
  return eightBit ? Math.max(-128, Math.min(127, Math.round(v * 128))) / 128 : Math.max(-1, Math.min(1, v));
}

/**
 * Loop fold: lay the second half of [start, end) over the first, so the region becomes a forward loop of
 * half the length. With `crossfade` the first half fades in while the second fades out: the frame after
 * the loop end is then the very frame the loop starts on. Audio outside the region is kept.
 */
export function foldLoop(buffer: AudioBuffer, start: number, end: number, crossfade: boolean): { buffer: AudioBuffer; loop: LoopRegion } {
  const half = Math.max(1, (end - start) >> 1);
  const out = new AudioBuffer({ length: buffer.length - (end - start) + half, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const eightBit = channels.every(is8BitData);
  channels.forEach((x, c) => {
    const o = out.getChannelData(c);
    o.set(x.subarray(0, start));
    for (let i = 0; i < half; i++) {
      const g = crossfade ? i / half : 0.5;
      o[start + i] = toGrid(x[start + i] * g + x[start + half + i] * (1 - g), eightBit);
    }
    o.set(x.subarray(end), start + half);
  });
  return { buffer: out, loop: { start, end: start + half, pingPong: false } };
}

/** A drawn cycle whose last eighth glides to the value it starts on, so repeating it has no step. */
export function seamlessCycle(cycle: number[]): number[] {
  const n = cycle.length >> 3;
  return cycle.map((v, i) => {
    const t = Math.max(0, i - (cycle.length - n) + 1) / (n + 1);
    return v * (1 - t) + cycle[0] * t;
  });
}
