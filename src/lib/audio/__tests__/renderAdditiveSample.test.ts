import { describe, it, expect } from 'vitest';
import { renderAdditiveSample, DEFAULT_ADDITIVE_SAMPLE, ADDITIVE_SAMPLE_RATE } from '../renderAdditiveSample';

describe('renderAdditiveSample', () => {
  it('renders the fundamental at the set pitch and length, and decays', () => {
    const pcm = renderAdditiveSample({ ...DEFAULT_ADDITIVE_SAMPLE, harmonics: [100, 0, 0, 0, 0, 0, 0, 0], pitchHz: 441, lengthMs: 1000, attackMs: 0, decayMs: 300 })!;
    expect(pcm.length).toBe(ADDITIVE_SAMPLE_RATE);
    let rising = 0;
    for (let i = 1; i < pcm.length; i++) if (pcm[i - 1] < 0 && pcm[i] >= 0) rising++;
    expect(Math.abs(rising - 441)).toBeLessThanOrEqual(2);
    const peak = (a: number, b: number) => Math.max(...Array.from(pcm.subarray(a, b), Math.abs));
    expect(peak(0, 2000)).toBeGreaterThan(peak(pcm.length - 2000, pcm.length) * 5);
  });

  it('returns null when every harmonic is silent', () => {
    expect(renderAdditiveSample({ ...DEFAULT_ADDITIVE_SAMPLE, harmonics: [0, 0, 0, 0, 0, 0, 0, 0] })).toBeNull();
  });
});
