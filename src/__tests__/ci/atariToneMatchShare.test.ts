// The Atari ST checker (tools/atari-st-prg-check.mts) scores each channel as the share of psgplay's tone changes
// Hatari plays in the same order.
import { describe, expect, it } from 'vitest';
import { matchShare } from '../../../tools/atariToneSampling';

const notes = [357, 379, 676, 238, 300, 450, 506, 536, 601, 716, 803, 851];

describe('Atari checker channel score', () => {
  it('costs one entry when one side has a single extra vibrato value', () => {
    const extra = [...notes.slice(0, 3), 380, ...notes.slice(3)];
    expect(matchShare(notes, extra, 24)).toBeGreaterThanOrEqual(11 / 12);
    expect(matchShare(extra, notes, 24)).toBeGreaterThanOrEqual(12 / 13);
  });

  it('still allows the two emulators to start up to 3 entries apart', () => {
    expect(matchShare(notes, [1, 2, 3, ...notes], 24)).toBe(1);
    expect(matchShare(notes, notes.slice(2), 24)).toBeCloseTo(10 / 12);
  });

  it('scores a genuinely different note list low', () => {
    const other = notes.map((p) => p + 7);
    expect(matchShare(notes, other, 24)).toBe(0);
    expect(matchShare(notes, [...notes].reverse(), 24)).toBeLessThan(0.5);
  });

  it('does not judge a list shorter than 4 entries', () => {
    expect(matchShare([1, 2, 3], [1, 2, 3], 24)).toBeNull();
  });
});
