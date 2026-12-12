/**
 * Bandwidth extension plumbing, with a fake model so it runs without ONNX: output length and rate,
 * chunking equal to one long run, and loop-aware context at the seam.
 */
import { describe, it, expect } from 'vitest';
import type * as OrtModule from 'onnxruntime-web/wasm';
import { extendBandwidth, bweLength, sincResample, runBwe, keepInBand, BWE_RATE } from '../bandwidthExtension';

class Tensor {
  data: Float32Array;
  constructor(_type: string, data: Float32Array) { this.data = data; }
}
const ort = { Tensor } as unknown as typeof OrtModule;
/** First difference: needs left context, like the real model's receptive field (well inside BWE_CONTEXT). */
const diffSession = (calls: number[] = []) => ({
  inputNames: ['x'], outputNames: ['y'],
  run: async (feeds: Record<string, Tensor>) => {
    const x = feeds.x.data;
    calls.push(x.length);
    return { y: { data: x.map((v, i) => (i ? v - x[i - 1] : v)) } };
  },
}) as unknown as OrtModule.InferenceSession;
/** The fake model over one long run, then the band below `rate`'s Nyquist put back as extendBandwidth does. */
const oneRun = (x: Float32Array, rate: number) => {
  const y = x.map((v, i) => (i ? v - x[i - 1] : v));
  keepInBand(y, x, rate / 2);
  return y;
};

describe('bandwidth extension', () => {
  it('outputs 48 kHz at the same duration, and chunks equal one long run', async () => {
    const x = Float32Array.from({ length: 30000 }, (_, i) => Math.sin(i * 0.37) * 0.8);
    const calls: number[] = [];
    const y = await extendBandwidth(ort, diffSession(calls), x, 8287);
    expect(y.length).toBe(bweLength(30000, 8287));
    expect(Math.abs(y.length / 48000 - 30000 / 8287)).toBeLessThan(1 / 48000);
    expect(calls.length).toBeGreaterThan(1);
    const x48 = sincResample(x, y.length, 8287 / BWE_RATE);
    expect(y).toEqual(oneRun(x48, 8287));
    const chunked = await runBwe(ort, diffSession(), x48);
    keepInBand(chunked, x48, 8287 / 2);
    expect(chunked).toEqual(y);
  });

  it('renders a forward loop body with its own end as left context, so the seam is continuous', async () => {
    const rate = 16574, start = 4608, end = 19920;
    // Flat -0.5 before the loop, a slow sine from 0 in the body; the body ends near +0.36, so the
    // seam steps down on repeat, while the step from the attack into the loop goes up.
    const x = Float32Array.from({ length: end }, (_, i) => (i < start ? -0.5 : 0.5 * Math.sin((i - start) * 0.01)));
    const y = await extendBandwidth(ort, diffSession(), x, rate, { start, end });
    expect(y.length).toBe(bweLength(end, rate));
    const lin = sincResample(x, y.length, rate / BWE_RATE);
    const s48 = bweLength(start, rate);
    // At the loop start the model saw the body's end (as on repeat), not the attack before the loop.
    expect(lin[s48] - lin[s48 - 1]).toBeGreaterThan(0.05);
    // Below the native Nyquist y is the band-limited input it was run on (keepInBand): mid-way down the
    // seam from the body's end (+0.36), where the attack context (lin) is mid-way up from -0.5.
    expect(y[s48]).toBeGreaterThan(0.05);
    expect(lin[s48]).toBeLessThan(-0.05);
    // Before the loop: plain run (the last frame before s48 sees the loop body as right context).
    const ref = oneRun(lin, rate);
    let worst = 0;
    for (let i = 1; i < s48 - 1; i++) worst = Math.max(worst, Math.abs(y[i] - ref[i]));
    expect(worst).toBeLessThan(1e-6);
  });
});
