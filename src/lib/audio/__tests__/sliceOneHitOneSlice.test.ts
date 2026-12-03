/**
 * One hit, one slice: an onset inside the sounding body of a hit merges into that hit, and a real
 * second hit 60 ms later still gets its own slice. Owner report 2026-12-03: on a sampler break a
 * ROM splice 70 ms into a kick cut the kick in two (a tiny slice in the middle of the drum).
 * Synthetic audio at 48 kHz (the browser's usual AudioContext rate); no owner file involved.
 */
import { describe, it, expect } from 'vitest';
import { BeatSliceAnalyzer } from '../BeatSliceAnalyzer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../../types/beatSlicer';

const SR = 48000;
const ms = (t: number): number => Math.round((t * SR) / 1000);

/** Deterministic noise in [-1, 1). */
function noise(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

/** Kick: 120 -> 45 Hz sweep, 150 ms decay, 2 ms beater click. `jumpAt` (samples into the kick)
 * shifts the body's phase by `jump` radians there: a splice inside the body, no new energy. */
function kick(d: Float32Array, at: number, jumpAt = -1, jump = 0): void {
  const n = noise(1);
  let phase = 0;
  for (let i = 0; at + i < d.length; i++) {
    const t = i / SR;
    phase += (2 * Math.PI * (45 + 75 * Math.exp(-t / 0.03))) / SR + (i === jumpAt ? jump : 0);
    d[at + i] += 0.9 * Math.exp(-t / 0.15) * Math.sin(phase) + (t < 0.002 ? 0.27 * n() : 0);
  }
}

/** Ghost snare: noise plus a 190 Hz body, 30 ms decay, 12 dB under the kick. */
function ghostSnare(d: Float32Array, at: number): void {
  const n = noise(7);
  for (let i = 0; i < ms(150) && at + i < d.length; i++) {
    const t = i / SR;
    d[at + i] += 0.25 * Math.exp(-t / 0.03) * (0.8 * n() + 0.4 * Math.sin(2 * Math.PI * 190 * t));
  }
}

function sliceStartsMs(data: Float32Array): number[] {
  const buffer = { sampleRate: SR, length: data.length, numberOfChannels: 1, duration: data.length / SR, getChannelData: () => data } as unknown as AudioBuffer;
  return new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG).map((s) => (s.startFrame * 1000) / SR);
}

describe('beat slicer: one hit, one slice', () => {
  it.each([30, 50, 70, 90])('keeps a kick with a splice %i ms into its body in one slice', (offset) => {
    const data = new Float32Array(SR);
    kick(data, ms(100), ms(offset), Math.PI / 2);
    const starts = sliceStartsMs(data);
    expect(starts.filter((t) => Math.abs(t - 100) <= 3)).toHaveLength(1);
    expect(starts.filter((t) => t > 103)).toEqual([]);
  });

  it('still cuts a ghost snare 60 ms after a kick into its own slice', () => {
    const data = new Float32Array(SR);
    kick(data, ms(100));
    ghostSnare(data, ms(160));
    const starts = sliceStartsMs(data).filter((t) => t > 0);
    expect(starts).toHaveLength(2);
    expect(Math.abs(starts[0] - 100)).toBeLessThanOrEqual(3);
    expect(Math.abs(starts[1] - 160)).toBeLessThanOrEqual(3);
  });

  it('still cuts a second kick 60 ms after the first into its own slice', () => {
    const data = new Float32Array(SR);
    kick(data, ms(100));
    kick(data, ms(160));
    const starts = sliceStartsMs(data).filter((t) => t > 0);
    expect(starts).toHaveLength(2);
    expect(Math.abs(starts[0] - 100)).toBeLessThanOrEqual(3);
    expect(Math.abs(starts[1] - 160)).toBeLessThanOrEqual(3);
  });
});
