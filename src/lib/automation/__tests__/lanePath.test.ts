import { describe, it, expect } from 'vitest';
import { makeLaneEvaluator, laneSampleRows, laneGridRows, lanePathD } from '../lanePath';
import type { AutomationPoint } from '@typedefs/automation';

const pts = (...pairs: [number, number][]): AutomationPoint[] =>
  pairs.map(([row, value]) => ({ row, value }));

describe('lane path (drawing only)', () => {
  it('passes through every point', () => {
    const p = pts([0, 0.1], [3.3, 0.9], [7.05, 0.4], [12, 1]);
    const f = makeLaneEvaluator(p, 'curve');
    for (const pt of p) expect(f(pt.row)).toBeCloseTo(pt.value, 9);
  });

  it('never overshoots 0..1 or the values either side of a segment', () => {
    // Sharp spikes and plateaus are the worst case for a plain cubic.
    const p = pts([0, 0], [1, 1], [1.05, 0], [2, 0], [2.5, 1], [3, 1], [6, 0], [6.2, 1]);
    const f = makeLaneEvaluator(p, 'curve');
    for (let i = 0; i < p.length - 1; i++) {
      const lo = Math.min(p[i].value, p[i + 1].value);
      const hi = Math.max(p[i].value, p[i + 1].value);
      for (let k = 0; k <= 50; k++) {
        const v = f(p[i].row + (p[i + 1].row - p[i].row) * (k / 50))!;
        expect(v).toBeGreaterThanOrEqual(Math.max(0, lo) - 1e-9);
        expect(v).toBeLessThanOrEqual(Math.min(1, hi) + 1e-9);
      }
    }
  });

  it('samples every point row so no dot sits off the line', () => {
    const p = pts([2.37, 1], [2.42, 0], [9.91, 0.5]);
    const rows = laneSampleRows(p, 16, 'curve');
    for (const pt of p) expect(rows).toContain(pt.row);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(rows.length).toBeGreaterThan(laneGridRows(16).length);
  });

  it('a steps lane holds its value and draws a step at each point', () => {
    const p = pts([4, 1], [4.05, 0]);
    const f = makeLaneEvaluator(p, 'steps');
    expect(f(4.02)).toBe(1);
    expect(f(4.04)).toBe(1);
    expect(f(5)).toBe(0);
    expect(laneSampleRows(p, 8, 'steps')).toContain(4.05 - 1e-3);
  });

  it('draws one continuous line from top to bottom edge', () => {
    const { line, fill } = lanePathD([0, 1, 2], [1, 5, 9], 10, 30);
    expect(line.match(/M/g)).toHaveLength(1);
    expect(line.startsWith('M 1.00 0')).toBe(true);
    expect(line.endsWith('9.00 30')).toBe(true);
    expect(fill.endsWith('Z')).toBe(true);
  });
});
