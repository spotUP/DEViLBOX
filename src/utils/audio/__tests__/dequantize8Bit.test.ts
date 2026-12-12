/**
 * 8-bit dequantize: on a known signal stored as 8-bit, the rebuilt waveform is
 * closer to the true signal than the 8-bit data, and never leaves the +/-0.5 LSB
 * quantization cell of the stored value. Detection reads the data, not a flag.
 */
import { describe, it, expect } from 'vitest';
import { dequantize8Bit, isEightBitSource, LSB_8BIT } from '../dequantize8Bit';

const RATE = 8363;
/** A two-partial tone at Amiga rate, quantized like MOD sample bytes (s8 / 128). */
function knownSignal(n: number): { truth: Float64Array; stored: Float32Array } {
  const truth = new Float64Array(n);
  const stored = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    truth[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / RATE) + 0.15 * Math.sin((2 * Math.PI * 660 * i) / RATE + 1);
    stored[i] = Math.round(truth[i] * 128) / 128;
  }
  return { truth, stored };
}

const errorDb = (a: ArrayLike<number>, truth: Float64Array) => {
  let e = 0;
  for (let i = 0; i < truth.length; i++) e += (a[i] - truth[i]) ** 2;
  return 10 * Math.log10(e / truth.length);
};

describe('dequantize8Bit', () => {
  it('drops the quantization noise floor and stays inside every quantization cell', () => {
    const { truth, stored } = knownSignal(8192);
    const out = dequantize8Bit(stored);
    const before = errorDb(stored, truth);
    const after = errorDb(out, truth);
    // Measured 2026-12-12: before -53.0 dB, after -57.4 dB (4.4 dB lower).
    expect(before).toBeCloseTo(-52.9, 0);
    expect(before - after).toBeGreaterThan(4);
    for (let i = 0; i < stored.length; i++) {
      expect(Math.abs(out[i] - stored[i])).toBeLessThanOrEqual(LSB_8BIT / 2);
    }
  });

  it('detects 8-bit source data from the values alone', () => {
    const { stored } = knownSignal(512);
    expect(isEightBitSource(stored)).toBe(true);
    expect(isEightBitSource(dequantize8Bit(stored))).toBe(false);
    expect(isEightBitSource(new Float32Array([0.25, 1 / 32768]))).toBe(false);
    expect(isEightBitSource(new Float32Array(0))).toBe(false);
  });
});
