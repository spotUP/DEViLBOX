import { describe, it, expect } from 'vitest';
import { foldsEffectColumns, hasHiddenEffect, shownEffectColumns, shownLaneEffectColumns, widestOpenWidths } from '../shownEffectColumns';
import { fitAndStretchChannelWidths } from '@/components/tracker/channelLayout';

describe('effect columns of the channel with the cursor only', () => {
  it('starts at three effect columns', () => {
    expect(foldsEffectColumns([1, 2, 2])).toBe(false);
    expect(foldsEffectColumns([1, 3, 2])).toBe(true);
    expect(foldsEffectColumns([])).toBe(false);
  });

  it('shows every column of the open channel and the first of the others', () => {
    expect(shownEffectColumns([5, 5, 2, 0], 1)).toEqual([1, 5, 1, 0]);
    expect(shownEffectColumns([5, 5], -1)).toEqual([1, 1]);
  });

  it('limits the text columns of a channel the same way', () => {
    expect(shownLaneEffectColumns([3, 0, 1], 1)).toEqual([1, 0, 1]);
    const lanes = [3, 2];
    expect(shownLaneEffectColumns(lanes, 3)).toBe(lanes);
    expect(shownLaneEffectColumns(undefined, 1)).toBeUndefined();
  });

  it('marks a command in any hidden column, a value without a type included', () => {
    expect(hasHiddenEffect({ effTyp: 4, eff: 1 }, 1, 8)).toBe(false);
    expect(hasHiddenEffect({ effTyp2: 4 }, 1, 8)).toBe(true);
    expect(hasHiddenEffect({ eff8: 1 }, 1, 8)).toBe(true);
    expect(hasHiddenEffect({ effTyp3: 4 }, 3, 3)).toBe(false); // drawn, not hidden
    expect(hasHiddenEffect({ effTyp5: 4 }, 1, 3)).toBe(false); // the channel has no fifth column
  });

  it('keeps one text size wherever the cursor is', () => {
    const folded = [100, 100, 100, 100], open = [180, 260, 180, 100];
    const reference = widestOpenWidths(folded, open);
    expect(reference).toEqual([100, 260, 100, 100]);
    const at = (ch: number) => fitAndStretchChannelWidths(folded.map((w, i) => (i === ch ? open[i] : w)), 40, 550, true, 1, 2, [], 0, 0, reference);
    for (const ch of [0, 1, 2, 3]) {
      expect(at(ch).scale).toBe(at(1).scale);
      expect(at(ch).leftEdge + at(ch).widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(550);
    }
    expect(at(1).scale).toBeCloseTo(550 / 600);
  });
});
