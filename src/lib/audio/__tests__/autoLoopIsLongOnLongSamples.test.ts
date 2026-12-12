/**
 * Owner report: "the auto loop looped too tight now, it looped like a chip loop for a long bass sample".
 * The sample editor's Auto button (WaveformProcessor.findBestLoopPoint) must give a long loop in the
 * sustain of a long sample, and the whole wave of a chip-length one.
 */
import { it, expect } from 'vitest';
import { WaveformProcessor } from '@/lib/audio/WaveformProcessor';
import { seamError } from '@/lib/audio/loopFit';

const buffer = (x: Float32Array, sampleRate: number) =>
  ({ length: x.length, sampleRate, numberOfChannels: 1, getChannelData: () => x }) as unknown as AudioBuffer;

/** A 55 Hz bass with one overtone, a noisy pluck in the first 8% and a slow decay. */
function decayingBass(seconds: number, rate: number): Float32Array {
  const x = new Float32Array(Math.round(seconds * rate));
  let seed = 1;
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const pluck = t < seconds * 0.08 ? (seed / 0x40000000 - 1) * 0.5 * (1 - t / (seconds * 0.08)) : 0;
    x[i] = Math.exp(-0.4 * t) * (0.7 * Math.sin(2 * Math.PI * 55 * t) + 0.2 * Math.sin(2 * Math.PI * 110.3 * t)) + pluck;
  }
  return x;
}

it('auto loop on a long decaying bass is a long sustain loop, not one tight period', () => {
  for (const rate of [48000, 8363]) {
    const x = decayingBass(2.5, rate);
    const { start, end } = WaveformProcessor.findBestLoopPoint(buffer(x, rate));
    expect((end - start) / x.length).toBeGreaterThanOrEqual(0.25); // many periods (one is 0.7% of it)
    expect(start / x.length).toBeGreaterThanOrEqual(0.15);         // past the pluck
    expect(end / x.length).toBeGreaterThanOrEqual(0.6);            // ends in the tail
    const peak = Math.abs(x[start + Math.round(rate / 220)]) + 1e-9;
    expect(seamError(x, start, end).jump / peak).toBeLessThan(0.25); // both ends on a zero crossing
  }
});

it('auto loop on a chip-length waveform is the whole wave', () => {
  const x = new Float32Array(64);
  for (let i = 0; i < 64; i++) x[i] = Math.sin((2 * Math.PI * i) / 32);
  expect(WaveformProcessor.findBestLoopPoint(buffer(x, 8363))).toEqual({ start: 0, end: 64 });
});
