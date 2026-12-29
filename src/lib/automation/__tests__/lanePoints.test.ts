/** The Select tool's arithmetic, and that Smooth plays the curve the bars show (owner 2026-12-29). */
import { describe, expect, it } from 'vitest';
import { interpolateAutomationValue, type AutomationPoint } from '@typedefs/automation';
import { bendPoint, handlePositions, isSmoothed, movePoints, pointRowsBetween, smoothPoints, withoutHandles } from '../lanePoints';
import { makeLaneEvaluator } from '../lanePath';

const lane: AutomationPoint[] = [{ row: 0, value: 0.15 }, { row: 8, value: 0.8 }, { row: 14, value: 0.45 }, { row: 22, value: 0.9 }, { row: 31, value: 0.3 }];

describe('points of a lane', () => {
  it('are selected by rows, dragged either way', () => {
    expect([...pointRowsBetween(lane, 8, 22)]).toEqual([8, 14, 22]);
    expect([...pointRowsBetween(lane, 22, 8)]).toEqual([8, 14, 22]);
    expect([...pointRowsBetween([{ row: 3.5, value: 0 }], 3, 3)]).toEqual([3.5]);
  });

  it('move together and replace a point they land on', () => {
    const { points, rows } = movePoints(lane, new Set([8, 14]), 8, 0.1, 64);
    expect(points.map((p) => p.row)).toEqual([0, 16, 22, 31]);
    expect(points[1].value).toBeCloseTo(0.9);
    expect(points[2].value).toBeCloseTo(0.55);
    expect([...rows]).toEqual([16, 22]);
  });

  it('stop as a group at the edges, so the shape stays', () => {
    const up = movePoints(lane, new Set([8, 14]), -100, 1, 64).points.filter((p) => p.row !== 31 && p.row !== 22);
    expect(up.map((p) => p.row)).toEqual([0, 6]);
    expect(up[0].value - up[1].value).toBeCloseTo(0.35);
    expect(up[0].value).toBeCloseTo(1);
    expect(movePoints(lane, new Set([31]), 100, 0, 32).points.at(-1)!.row).toBe(31);
  });
});

describe('Smooth', () => {
  it('plays the curve through the points that the bars show, and never past a point', () => {
    const smooth = smoothPoints(lane);
    const shown = makeLaneEvaluator(lane);
    for (let row = 0; row <= 31; row += 0.25) {
      const played = interpolateAutomationValue(smooth, row, 'linear', 'bezier')!;
      expect(played, `row ${row}`).toBeCloseTo(shown(row)!, 5);
      expect(played).toBeGreaterThanOrEqual(0.15 - 1e-6);
      expect(played).toBeLessThanOrEqual(0.9 + 1e-6);
    }
    expect(withoutHandles(smooth)).toEqual(lane);
  });

  it('knows handles that nobody bent', () => {
    const smooth = smoothPoints(lane);
    expect(isSmoothed(smooth)).toBe(true);
    expect(isSmoothed(smooth.map((p, i) => (i === 1 ? { ...p, handleOut: { row: 1, value: 0.2 } } : p)))).toBe(false);
  });
});

describe('the handles of a point', () => {
  it('lie on the straight line until they are set, and end points have one', () => {
    const at = handlePositions(lane, 8);
    expect(at.in!.row).toBeCloseTo(8 - 8 / 3);
    expect(at.in!.value).toBeCloseTo(0.8 - 0.65 / 3);
    expect(Object.keys(handlePositions(lane, 0))).toEqual(['out']);
    expect(Object.keys(handlePositions(lane, 31))).toEqual(['in']);
  });

  it('turn together, and apart on a corner', () => {
    const smooth = smoothPoints(lane);
    const bent = bendPoint(smooth, 14, 'out', { row: 18, value: 0.65 });
    expect(bent.handleOut!.row).toBeCloseTo(4);
    expect(bent.handleOut!.value).toBeCloseTo(0.2);
    expect(bent.handleIn!.row).toBeCloseTo(-2);
    expect(bent.handleIn!.value).toBeCloseTo(-0.1);
    const corner = smooth.map((p) => (p.row === 14 ? { ...p, corner: true } : p));
    expect(bendPoint(corner, 14, 'out', { row: 18, value: 0.65 }).handleIn).toBeUndefined();
  });

  it('stay between their point and the neighbour', () => {
    expect(bendPoint(lane, 14, 'out', { row: 60, value: 2 }).handleOut).toEqual({ row: 8, value: 1 - 0.45 });
    expect(bendPoint(lane, 14, 'out', { row: 3, value: 0.45 }).handleOut!.row).toBe(1);
    expect(bendPoint(lane, 14, 'in', { row: 20, value: 0.45 }).handleIn!.row).toBe(-1);
  });
});
