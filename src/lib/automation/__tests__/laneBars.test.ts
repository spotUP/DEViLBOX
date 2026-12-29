/**
 * Lanes as stripes of bars (look E): the room a channel reserves, the bars read from the points,
 * and the two tools that write spans. The lane data stays points; reading bars never changes it.
 */
import { describe, it, expect } from 'vitest';
import type { AutomationCurve } from '@typedefs/automation';
import { BAR_HELD, BAR_SET, BAR_SLIDE, LANE_STRIPE_W, laneBarRect, laneStripeReserve } from '@engine/renderer/laneRects';
import { cellBarData, erasePoints, laneBarData, rampPoints, stripeCounts, stripeParameters } from '../laneBars';
import { buildLanesSnapshot } from '../laneSnapshot';
import { makeLaneEvaluator } from '../lanePath';

const curve = (patternId: string, channelIndex: number, parameter: string, points: [number, number][], mode: AutomationCurve['mode'] = 'curve') =>
  ({ id: `${patternId}-${channelIndex}-${parameter}`, patternId, channelIndex, parameter, mode, interpolation: 'linear', enabled: true,
    points: points.map(([row, value]) => ({ row, value })) }) as unknown as AutomationCurve;
const patterns = [{ id: 'p0', length: 16 }, { id: 'p1', length: 16 }];

describe('reserved width', () => {
  const curves = [
    curve('p0', 0, 'tb303.cutoff', [[0, 0], [15, 1]]),
    curve('p1', 0, 'tb303.resonance', [[0, 0.5], [15, 0.5]]),
    curve('p0', 2, 'mixer.volume', [[0, 1], [15, 1]]),
    curve('p0', -1, 'dub.echoIntensity', [[0, 0], [15, 1]]),
  ];

  it('is one stripe per lane of the channel across the whole song, the same in every pattern', () => {
    expect(stripeParameters(curves, 0)).toEqual(['tb303.cutoff', 'tb303.resonance']);
    expect([...stripeCounts(curves)]).toEqual([2, undefined, 1]);
    const snap = buildLanesSnapshot(patterns, curves, new Map())!;
    for (const id of ['p0', 'p1']) {
      expect(laneStripeReserve(snap[id][0], {})).toBe(2 * LANE_STRIPE_W);
      expect(laneStripeReserve(snap[id][2], {})).toBe(LANE_STRIPE_W);
      expect(laneStripeReserve(snap[id][1], {})).toBe(0);
    }
    // The pattern without that lane keeps the stripe, empty.
    expect(snap.p1[0]!.stripes![0]).toBeNull();
    expect(snap.p0[0]!.stripes![0]!.bars).toHaveLength(16);
  });

  it('is none in a collapsed channel', () => {
    const snap = buildLanesSnapshot(patterns, curves, new Map())!;
    expect(laneStripeReserve(snap.p0[0], { collapsed: true })).toBe(0);
  });

  it('does not change when a lane opens, closes or gets a point: the same counts array', () => {
    const counts = stripeCounts(curves);
    const painted = curves.map((c, i) => (i === 0 ? { ...c, points: [...c.points, { row: 4, value: 0.3 }] } : c));
    expect(stripeCounts(painted)).toBe(counts);
    const open = buildLanesSnapshot(patterns, curves, new Map(), { channelIndex: 0, parameter: 'tb303.cutoff' })!;
    expect(laneStripeReserve(open.p0[0], {})).toBe(2 * LANE_STRIPE_W);
  });
});

describe('bars of a lane', () => {
  it('are the value the lane plays on each row, for a curved lane too, and leave the lane as it was', () => {
    const c = curve('p0', 0, 'tb303.cutoff', [[0, 0.1], [5.5, 0.9], [12, 0.2]], 'bezier' as AutomationCurve['mode']);
    const saved = JSON.stringify(c);
    const at = makeLaneEvaluator(c.points, c.mode);
    const { bars, kinds } = laneBarData(c.points, c.mode, 16);
    for (let r = 0; r < 16; r++) expect(bars[r]).toBeCloseTo(Math.min(1, Math.max(0, at(r) ?? 0)), 6);
    expect(kinds[0]).toBe(BAR_SET);
    expect(kinds[3]).toBe(BAR_SLIDE);
    expect(kinds[12]).toBe(BAR_SET);
    expect(kinds[14]).toBe(BAR_HELD);
    buildLanesSnapshot(patterns, [c], new Map(), { channelIndex: 0, parameter: 'tb303.cutoff' });
    expect(JSON.stringify(c)).toBe(saved);
  });

  it('draws a set bar full height, a slide as a thinner bar, a held bar faint, none wider than the lane', () => {
    const set = laneBarRect(1, BAR_SET, 24, 14);
    const slide = laneBarRect(0.5, BAR_SLIDE, 24, 14);
    const held = laneBarRect(0.5, BAR_HELD, 24, 14);
    expect(set.x + set.w).toBe(23);
    expect(set.h).toBe(12);
    expect(slide.h).toBeLessThan(set.h);
    expect(held.alpha).toBeLessThan(slide.alpha);
  });
});

describe('bars of a cell column', () => {
  it('a cell value is a Set, a row without one shows the last value as held', () => {
    const { bars, kinds } = cellBarData([undefined, 255, undefined, null, 0, 51], 255);
    expect(Array.from(kinds)).toEqual([BAR_HELD, BAR_SET, BAR_HELD, BAR_HELD, BAR_SET, BAR_SET]);
    expect(Array.from(bars, (v) => Math.round(v * 10) / 10)).toEqual([0, 1, 1, 1, 0, 0.2]);
  });
});

describe('ramp and erase', () => {
  const points = [{ row: 0, value: 0 }, { row: 4, value: 1 }, { row: 6.5, value: 0.5 }, { row: 12, value: 0.2 }];

  it('ramp sets both ends and clears between; a lane in steps gets a point on every row', () => {
    expect(rampPoints(points, 2, 0.2, 8, 0.8)).toEqual([{ row: 0, value: 0 }, { row: 2, value: 0.2 }, { row: 8, value: 0.8 }, { row: 12, value: 0.2 }]);
    const steps = rampPoints([], 8, 0.8, 6, 0.4, true);
    expect(steps.map((p) => p.row)).toEqual([6, 7, 8]);
    expect(steps[1].value).toBeCloseTo(0.6, 6);
  });

  it('erase removes the points on its rows and no other', () => {
    expect(erasePoints(points, 6, 4)).toEqual([{ row: 0, value: 0 }, { row: 12, value: 0.2 }]);
    expect(points).toHaveLength(4);
  });
});
