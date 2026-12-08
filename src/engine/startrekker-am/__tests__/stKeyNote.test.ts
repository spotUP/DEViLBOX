import { describe, it, expect } from 'vitest';
import { stPeriodForKey } from '../stKeyNote';

describe('StarTrekker AM key period', () => {
  it('keeps ProTracker periods inside C-1..B-3', () => {
    expect(stPeriodForKey(36)).toBe(428); // C-2
    expect(stPeriodForKey(59)).toBe(113); // B-3
  });
  it('gives a key at an empty song typing octave (C4) a period, not silence', () => {
    expect(stPeriodForKey(60)).toBe(107);
    expect(stPeriodForKey(23)).toBe(907); // B-0
  });
});
