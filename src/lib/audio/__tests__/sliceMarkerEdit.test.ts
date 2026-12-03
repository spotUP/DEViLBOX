/** Hand fixes for a slice boundary: nudge, snap, audition windows, zoom window. */
import { describe, it, expect } from 'vitest';
import { nudgeSliceEdge, sliceAuditionRange, markerViewWindow } from '../sliceMarkerEdit';
import type { BeatSlice } from '../../../types/beatSlicer';

const RATE = 44100;
const slice = (id: string, start: number, end: number): BeatSlice => ({
  id, startFrame: start, endFrame: end, startTime: start / RATE, endTime: end / RATE, confidence: 1,
});
const three = [slice('a', 0, 10000), slice('b', 10000, 20000), slice('c', 20000, 30000)];

describe('slice marker hand edits', () => {
  it('nudges the end marker and keeps the next slice joined', () => {
    const moved = nudgeSliceEdge(three, 1, 'end', -1, RATE, 100);
    expect(moved[1].endFrame).toBe(19999);
    expect(moved[2].startFrame).toBe(19999);
    expect(moved[2].startTime).toBeCloseTo(19999 / RATE);
  });

  it('nudges the start marker and keeps the previous slice joined', () => {
    const moved = nudgeSliceEdge(three, 1, 'start', 44, RATE, 100);
    expect(moved[1].startFrame).toBe(10044);
    expect(moved[0].endFrame).toBe(10044);
  });

  it('clamps between the neighbours and never moves the sample start or end', () => {
    expect(nudgeSliceEdge(three, 1, 'start', -50000, RATE, 100)[1].startFrame).toBe(100);
    expect(nudgeSliceEdge(three, 1, 'end', 50000, RATE, 100)[1].endFrame).toBe(29900);
    expect(nudgeSliceEdge(three, 0, 'start', 10, RATE, 100)).toBe(three);
    expect(nudgeSliceEdge(three, 2, 'end', -10, RATE, 100)).toBe(three);
  });

  it('snaps to the zero crossing at or before the target, and a forward step still goes forward', () => {
    const data = new Float32Array(30000).fill(1);
    for (let i = 10020; i < 10060; i++) data[i] = -1; // crossings at 10020 and 10060
    expect(nudgeSliceEdge(three, 1, 'start', 50, RATE, 100, data)[1].startFrame).toBe(10020);
    expect(nudgeSliceEdge(three, 1, 'start', 5, RATE, 100, data)[1].startFrame).toBe(10005);
    expect(nudgeSliceEdge(three, 1, 'start', -5, RATE, 100, data)[1].startFrame).toBe(9995);
  });

  it('gives the first and last 150 ms of a slice, whole slice when shorter', () => {
    const long = slice('l', 0, RATE);
    expect(sliceAuditionRange(long, 'start', RATE)).toEqual({ startFrame: 0, endFrame: 6615 });
    expect(sliceAuditionRange(long, 'tail', RATE)).toEqual({ startFrame: RATE - 6615, endFrame: RATE });
    expect(sliceAuditionRange(slice('s', 100, 200), 'tail', RATE)).toEqual({ startFrame: 100, endFrame: 200 });
  });

  it('centres a zoom window on the marker inside the sample', () => {
    const [s, e] = markerViewWindow(5000, 10000, 1000);
    expect(s).toBeCloseTo(0.45);
    expect(e).toBeCloseTo(0.55);
    expect(markerViewWindow(0, 10000, 1000)).toEqual([0, 0.1]);
  });
});
