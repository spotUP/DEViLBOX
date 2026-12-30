import { describe, expect, it } from 'vitest';
import { MARGIN, countsOf, judge, translatedMips, type Counts } from '../verdict';

/** A run of five seconds; the tests change what matters */
const counts = (over: Partial<Counts>): Counts => ({
  ...countsOf(new Array(28).fill(0)),
  samples: 5 * 46875,
  rate: 46875,
  notes: 16,
  peak: 100000,
  // 2,304 per sample is 108 million per second
  instructions: 5 * 46875 * 2304,
  clockInstructions: 5 * 46875 * 2304,
  perSample: { median: 2304, high: 2400, most: 3000 },
  distinctPerSample: { median: 1500, high: 1800, most: 2500 },
  distinctPer64: { median: 3000, most: 5000 },
  distinctInAll: 9000,
  ...over,
});

describe('the verdict of the Virus ROM page', () => {
  it('reads the measured speed table and goes straight between its points', () => {
    expect(translatedMips(10)).toBe(365);
    expect(translatedMips(1000)).toBe(365);
    expect(translatedMips(4000)).toBe(289);
    expect(translatedMips(5000)).toBeCloseTo((289 + 234) / 2, 6);
    expect(translatedMips(20000)).toBe(42);
    expect(translatedMips(100000)).toBe(42);
  });

  it('says go when the careful estimate has the margin over the need', () => {
    const r = judge(counts({}));
    expect(r.needMips).toBeCloseTo(108, 6);
    expect(r.worstMips).toBeCloseTo(translatedMips(3000), 6);
    expect(r.worstMips).toBeGreaterThan(108 * MARGIN);
    expect(r.verdict).toBe('go');
    expect(r.headline).toMatch(/^Go: /);
  });

  it('says stop when even the hopeful estimate is under the need', () => {
    const r = judge(counts({ distinctPerSample: { median: 12000, high: 13000, most: 14000 }, distinctPer64: { median: 20000, most: 21000 } }));
    expect(r.bestMips).toBe(60);
    expect(r.verdict).toBe('stop');
    expect(r.headline).toMatch(/^Stop: /);
  });

  it('says unsure between the two', () => {
    // one sample is small, 64 samples walk a lot of code
    const r = judge(counts({ distinctPer64: { median: 9000, most: 12000 } }));
    expect(r.bestMips).toBeGreaterThan(108);
    expect(r.worstMips).toBeLessThan(108 * MARGIN);
    expect(r.verdict).toBe('unsure');
  });

  it('counts code the firmware keeps changing at the speed of the interpreter', () => {
    // a tenth of all instructions from changed words: 1 / (0.9 / 365 + 0.1 / 25)
    const r = judge(counts({ distinctPerSample: { median: 500, high: 500, most: 500 }, distinctPer64: { median: 500, most: 500 }, programWrites: 1000, instructionsFromWrittenWords: 5 * 46875 * 230.4 }));
    expect(r.changedShare).toBeCloseTo(0.1, 6);
    expect(r.worstMips).toBeCloseTo(1 / (0.9 / 365 + 0.1 / 25), 6);
    expect(r.verdict).toBe('unsure');
    expect(r.reasons.join(' ')).toMatch(/10\.0 % of the instructions ran from program words the firmware changed/);
  });

  it('gives no verdict on a silent run', () => {
    const r = judge(counts({ peak: 0 }));
    expect(r.verdict).toBe('unsure');
    expect(r.headline).toMatch(/stayed silent/);
  });
});
