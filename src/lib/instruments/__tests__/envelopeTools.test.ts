import { describe, it, expect } from 'vitest';
import type { EnvelopePoints } from '@typedefs/tracker';
import {
  addPoint, DEFAULT_SHAPES, fitEnvelope, flatEnvelope, mapKeys, movePoint, removePoint, scaleEnvelope, setLoopEnd, toggleSustain,
} from '../envelopeTools';

const env = (points: [number, number][], marks: Partial<EnvelopePoints> = {}): EnvelopePoints => ({
  enabled: true, points: points.map(([tick, value]) => ({ tick, value })), sustainPoint: null, loopStartPoint: null, loopEndPoint: null, ...marks,
});
const flat = (e: EnvelopePoints) => e.points.map((p) => [p.tick, p.value]);

describe('envelope edits', () => {
  const three = env([[0, 64], [10, 32], [20, 0]], { sustainPoint: 1, loopStartPoint: 0, loopEndPoint: 2 });

  it('keeps a moved point between its neighbours and the first at tick 0', () => {
    expect(flat(movePoint(three, 1, 99, 99, 'volume'))[1]).toEqual([19, 64]);
    expect(flat(movePoint(three, 1, -5, -5, 'volume'))[1]).toEqual([1, 0]);
    expect(flat(movePoint(three, 0, 9, 50, 'volume'))[0]).toEqual([0, 50]);
    expect(flat(movePoint(three, 2, 999, 64, 'panning'))[2]).toEqual([324, 63]);
  });

  it('keeps the marks on their points when a point is added or removed', () => {
    const { env: added, index } = addPoint(three, 5, 40, 'volume');
    expect(index).toBe(1);
    expect([added.sustainPoint, added.loopStartPoint, added.loopEndPoint]).toEqual([2, 0, 3]);
    expect(removePoint(added, 1)).toEqual(three);
    const without = removePoint(three, 2);
    expect([without.sustainPoint, without.loopStartPoint, without.loopEndPoint]).toEqual([1, null, null]);
  });

  it('holds at most 12 points and at least two', () => {
    let e = flatEnvelope('volume');
    for (let t = 1; t < 30; t++) e = addPoint(e, t, 10, 'volume').env;
    expect(e.points).toHaveLength(12);
    expect(removePoint(flatEnvelope('volume'), 1).points).toHaveLength(2);
  });

  it('scales time and level, panning around the centre, without two points on one tick', () => {
    expect(flat(scaleEnvelope(three, 2, 0.5, 'volume'))).toEqual([[0, 32], [20, 16], [40, 0]]);
    expect(flat(scaleEnvelope(env([[0, 32], [10, 52]]), 1, 0.5, 'panning'))).toEqual([[0, 32], [10, 42]]);
    expect(flat(scaleEnvelope(three, 0.01, 1, 'volume')).map(([t]) => t)).toEqual([0, 1, 2]);
    expect(flat(scaleEnvelope(three, 99, 1, 'volume')).map(([t]) => t)).toEqual([0, 323, 324]);
  });

  it('sets and removes the marks', () => {
    expect(toggleSustain(three, 1).sustainPoint).toBeNull();
    const loop = setLoopEnd(env([[0, 1], [5, 2], [9, 3]]), 'start', 1);
    expect([loop.loopStartPoint, loop.loopEndPoint]).toEqual([1, 2]);
    expect(setLoopEnd(loop, 'end', 0)).toMatchObject({ loopStartPoint: 0, loopEndPoint: 0 });
  });

  it('has ten built-in shapes for each envelope, all inside the limits', () => {
    for (const kind of ['volume', 'panning'] as const) {
      expect(DEFAULT_SHAPES[kind]).toHaveLength(10);
      for (const s of DEFAULT_SHAPES[kind]) expect(fitEnvelope(s.env, kind), s.name).toEqual(s.env);
    }
  });

  it('maps the dragged keys in both directions and leaves the others', () => {
    const map = mapKeys(mapKeys(undefined, 10, 12, 1), 11, 9, 2);
    expect(map).toHaveLength(96);
    expect(map.slice(8, 14)).toEqual([0, 2, 2, 2, 1, 0]);
  });
});
