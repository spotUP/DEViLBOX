import { describe, it, expect } from 'vitest';
import { previewEnhanceChannel } from '../enhancePreview';

const sine = (n: number, freq: number, sr: number, amp = 0.5) =>
  Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / sr));
const rms = (x: Float32Array, from = 0) => Math.sqrt(x.subarray(from).reduce((a, v) => a + v * v, 0) / (x.length - from));

describe('previewEnhanceChannel', () => {
  it('gates quiet samples and keeps loud ones (denoise)', () => {
    const out = previewEnhanceChannel(Float32Array.from([0.0005, -0.0005, 0.5, -0.5]), 8363, { kind: 'denoise', threshold: -40 }).data;
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
    expect(out[2]).toBeCloseTo(0.5, 3);
    expect(out[3]).toBeCloseTo(-0.5, 3);
  });

  it('adds the high-passed copy only above the punch corner', () => {
    const sr = 22050;
    const low = sine(4000, 100, sr), high = sine(4000, 8000, sr);
    expect(rms(previewEnhanceChannel(low, sr, { kind: 'punch', amount: 100 }).data, 1000)).toBeCloseTo(rms(low, 1000), 2);
    expect(rms(previewEnhanceChannel(high, sr, { kind: 'punch', amount: 100 }).data, 1000)).toBeGreaterThan(rms(high, 1000) * 1.8);
  });

  it('renders the exciter at 44.1 kHz with the real render length, dry only at mix 0', () => {
    const input = sine(8363, 440, 8363);
    const { data, sampleRate } = previewEnhanceChannel(input, 8363, { kind: 'exciter', drive: 40, mix: 0, frequency: 4000 });
    expect(sampleRate).toBe(44100);
    expect(data.length).toBe(Math.ceil((input.length / 8363) * 44100));
    expect(rms(data)).toBeCloseTo(rms(input), 2);
    const wet = previewEnhanceChannel(input, 8363, { kind: 'exciter', drive: 100, mix: 100, frequency: 2000 }).data;
    expect(wet.every(Number.isFinite)).toBe(true);
  });
});
