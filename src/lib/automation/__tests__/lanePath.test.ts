import { describe, it, expect } from 'vitest';
import { makeLaneEvaluator, laneSampleRows, laneGridRows, lanePathD, sampleLane, LANE_SAMPLES_PER_CELL } from '../lanePath';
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

describe('lane samples (the lane drawn behind the notes)', () => {
  it('samples a ramp at the four slice middles of every row, as makeLaneEvaluator gives them', () => {
    const p = pts([0, 0.2], [8, 0.9], [15, 0.4]);
    const lane = sampleLane(p, 16, 'curve')!;
    const f = makeLaneEvaluator(p, 'curve');
    expect(lane.held).toBe(false);
    expect(lane.samples).toHaveLength(16 * LANE_SAMPLES_PER_CELL);
    expect(lane.range).toBeCloseTo(0.7, 6);
    for (let row = 0; row < 16; row++) {
      [-0.375, -0.125, 0.125, 0.375].forEach((d, j) => {
        expect(lane.samples[row * LANE_SAMPLES_PER_CELL + j]).toBeCloseTo(f(row + d)!, 6);
      });
    }
  });

  it('flags a lane held at one value and gives it no samples', () => {
    const lane = sampleLane(pts([0, 0.6], [32, 0.6], [63, 0.6]), 64)!;
    expect(lane.held).toBe(true);
    expect(lane.value).toBeCloseTo(0.6, 9);
    expect(lane.samples).toHaveLength(0);
  });

  it('treats a one-point lane as held at that point, and no points as no lane', () => {
    const lane = sampleLane(pts([5, 0.25]), 16)!;
    expect(lane.held).toBe(true);
    expect(lane.value).toBe(makeLaneEvaluator(pts([5, 0.25]))(0));
    expect(sampleLane([], 16)).toBeNull();
  });

  it('keeps a step lane a step', () => {
    const lane = sampleLane(pts([0, 0], [2, 1]), 4, 'steps')!;
    // The step is at the middle of row 2's cell, where that row's value sits.
    expect([...lane.samples.slice(0, 10)]).toEqual(new Array(10).fill(0));
    expect([...lane.samples.slice(10)]).toEqual(new Array(6).fill(1));
  });
});
