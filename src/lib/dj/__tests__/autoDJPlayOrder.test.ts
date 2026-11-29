import { describe, it, expect } from 'vitest';
import { autoDJPlayOrder } from '../autoDJPlayOrder';

describe('autoDJPlayOrder', () => {
  it('lists the track on air, the next one, the planned order, then the rest', () => {
    expect(autoDJPlayOrder(6, 2, 4, [4, 0, 5])).toEqual([2, 4, 0, 5, 1, 3]);
  });

  it('keeps playlist order when nothing is planned', () => {
    expect(autoDJPlayOrder(4, -1, -1, [])).toEqual([0, 1, 2, 3]);
  });

  it('drops duplicates and indices outside the playlist', () => {
    expect(autoDJPlayOrder(3, 1, 1, [7, -2, 1, 0])).toEqual([1, 0, 2]);
  });
});
