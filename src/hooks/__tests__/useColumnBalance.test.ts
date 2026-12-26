import { describe, it, expect } from 'vitest';
import { balanceColumns, planColumnPadding } from '../useColumnBalance';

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

describe('balanceColumns', () => {
  const card = (left: number, bottom: number, height: number): HTMLElement => {
    const el = document.createElement('div');
    el.style.border = '1px solid';
    el.getBoundingClientRect = () => ({ left, bottom, height }) as DOMRect;
    return el;
  };
  const run = (shortBottom: number): string => {
    const c = document.createElement('div');
    c.style.columnCount = '2';
    const items = [card(0, 3000, 3000), card(400, shortBottom, shortBottom)];
    c.append(...items);
    document.body.append(c);
    balanceColumns([{ c, items }], new Map());
    c.remove();
    return items[1].style.minHeight;
  };

  it('stretches the last card of the shorter column', () => {
    expect(run(3000 - window.innerHeight / 2)).toBe('3000px');
  });

  it('never stretches a card by more than one screen', () => {
    expect(run(100)).toBe('');
  });
});
