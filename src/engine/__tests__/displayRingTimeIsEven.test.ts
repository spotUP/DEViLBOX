/**
 * The smooth pattern scroll reads displayRingTime once per frame. currentTime moves in 128-frame render quanta
 * (2.67 ms at 48 kHz), so read raw on a 120 Hz frame (8.33 ms) the per-frame step was 5.3 / 8.0 / 10.7 ms
 * (+/-45 % scroll speed). The display time must step evenly, stay monotonic and stay on the audio clock.
 */
import { describe, it, expect } from 'vitest';
import { displayRingTime } from '../audioLatency';

const QUANTUM = 128 / 48000;
const FRAME_MS = 1000 / 120;

/** currentTime as a browser reports it at wall time ms: whole quanta rendered, rendered in bursts of `burst` quanta. */
function quantisedCtxTime(ms: number, burst = 1, rate = 1): number {
  const step = QUANTUM * burst;
  return Math.floor((ms / 1000) * rate / step) * step;
}

function frameSteps(burst: number, rate = 1, frames = 1200) {
  const ctx = { currentTime: 0 };
  const steps: number[] = [];
  const lags: number[] = [];
  let prev = -1;
  for (let i = 0; i < frames; i++) {
    const ms = 1000 + i * FRAME_MS;
    ctx.currentTime = quantisedCtxTime(ms, burst, rate);
    const t = displayRingTime(ctx, ms);
    if (prev >= 0 && i > 60) steps.push(t - prev);
    lags.push(t - ctx.currentTime);
    prev = t;
  }
  return { steps, lags };
}

const stats = (xs: number[]) => {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  return { mean, sd, min: Math.min(...xs), max: Math.max(...xs) };
};

describe('displayRingTime', () => {
  it('raw currentTime steps unevenly per frame (the bug this guards)', () => {
    const raw: number[] = [];
    for (let i = 1; i < 600; i++) raw.push(quantisedCtxTime(1000 + i * FRAME_MS) - quantisedCtxTime(1000 + (i - 1) * FRAME_MS));
    expect(stats(raw).sd / stats(raw).mean).toBeGreaterThan(0.1);
  });

  it.each([1, 4])('steps evenly per frame when currentTime moves in %i-quantum bursts', (burst) => {
    const { steps, lags } = frameSteps(burst);
    const s = stats(steps);
    expect(s.mean * 1000).toBeCloseTo(FRAME_MS, 1);
    expect(s.sd / s.mean).toBeLessThan(0.02);
    expect(s.min).toBeGreaterThan(0);
    for (const lag of lags) {
      expect(lag).toBeGreaterThanOrEqual(0);
      expect(lag).toBeLessThanOrEqual(0.03 + 1e-9);
    }
  });

  it('does not drift away from an audio clock that runs 0.1 % fast or slow', () => {
    for (const rate of [1.001, 0.999]) {
      const { lags, steps } = frameSteps(1, rate, 12000);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...lags.slice(-100))).toBeLessThanOrEqual(0.03 + 1e-9);
      expect(Math.min(...lags.slice(-100))).toBeGreaterThanOrEqual(0);
    }
  });

  it('holds within the lead while audio stalls, and resets when currentTime goes back', () => {
    const ctx = { currentTime: 5 };
    displayRingTime(ctx, 0);
    expect(displayRingTime(ctx, 500)).toBeCloseTo(5.03, 6);
    ctx.currentTime = 1;
    expect(displayRingTime(ctx, 600)).toBe(1);
  });
});
