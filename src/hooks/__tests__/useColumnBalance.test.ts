import { describe, it, expect } from 'vitest';
import { planColumnPadding } from '../useColumnBalance';

describe('planColumnPadding', () => {
  it('stretches the last item of the shorter column to the tallest bottom', () => {
    const items = [
      { left: 10, bottom: 100 },
      { left: 10, bottom: 260 },
      { left: 400, bottom: 180 },
      { left: 400.6, bottom: 300 }, // sub-pixel left still the same column
    ];
    expect(planColumnPadding(items)).toEqual([{ index: 1, extra: 40 }]);
  });

  it('does nothing with one column', () => {
    expect(planColumnPadding([{ left: 0, bottom: 50 }, { left: 0, bottom: 90 }])).toEqual([]);
  });

  it('ignores sub-pixel differences', () => {
    expect(planColumnPadding([{ left: 0, bottom: 99.6 }, { left: 300, bottom: 100 }])).toEqual([]);
  });

  it('picks the lowest item per column even when it is not last in order', () => {
    expect(planColumnPadding([
      { left: 0, bottom: 200 }, { left: 0, bottom: 120 }, { left: 300, bottom: 250 },
    ])).toEqual([{ index: 0, extra: 50 }]);
  });
});
