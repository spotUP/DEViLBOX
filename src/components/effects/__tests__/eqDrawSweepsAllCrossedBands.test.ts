import { describe, it, expect } from 'vitest';
import { sweepBands, eqYToValue } from '../eqDraw';

const centers = [0, 10, 20, 30, 40, 50];
const asMap = (r: Array<[number, number]>) => new Map(r);

describe('eqDraw sweepBands', () => {
  it('a press with no movement sets only the band under the pointer', () => {
    expect(sweepBands(centers, { x: 21, y: 7 }, { x: 21, y: 7 })).toEqual([[2, 7]]);
  });

  it('a fast sweep sets every skipped band on the line between the points', () => {
    const m = asMap(sweepBands(centers, { x: 0, y: 0 }, { x: 50, y: 100 }));
    expect([...m.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(m.get(1)).toBeCloseTo(20);
    expect(m.get(3)).toBeCloseTo(60);
    expect(m.get(5)).toBe(100);
  });

  it('a reverse sweep interpolates the same way', () => {
    const m = asMap(sweepBands(centers, { x: 45, y: 100 }, { x: 5, y: 20 }));
    expect([...m.keys()].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(m.get(0)).toBe(20);
    expect(m.get(4)).toBeCloseTo(90);
    expect(m.get(2)).toBeCloseTo(50);
  });

  it('the pointer past the last band still sets the last band', () => {
    expect(sweepBands(centers, { x: 80, y: 3 }, { x: 90, y: 4 })).toEqual([[5, 4]]);
  });
});

describe('eqDraw eqYToValue', () => {
  it('maps top/bottom/middle and clamps', () => {
    expect(eqYToValue(0, 100, -12, 12)).toBe(12);
    expect(eqYToValue(100, 100, -12, 12)).toBe(-12);
    expect(eqYToValue(50, 100, -12, 12)).toBe(0);
    expect(eqYToValue(-20, 100, -12, 12)).toBe(12);
  });
});
