/** Hand edits on slices: typed bars, tempo, hit labels, marker moves. */
import { describe, it, expect } from 'vitest';
import { parseLoopBars, loopBarsForTempo, setSliceHitClass, carryHitClasses, moveSliceMarker } from '../BeatSliceAnalyzer';
import type { BeatSlice } from '../../../types/beatSlicer';

const RATE = 44100;
const slice = (id: string, start: number, end: number): BeatSlice => ({
  id, startFrame: start, endFrame: end, startTime: start / RATE, endTime: end / RATE, confidence: 1,
});
const three = [slice('a', 0, 10000), slice('b', 10000, 20000), slice('c', 20000, 30000)];

describe('slice editing', () => {
  it('parses odd loop lengths', () => {
    expect(parseLoopBars('7/8')).toBe(0.875);
    expect(parseLoopBars('4.5')).toBe(4.5);
    expect(parseLoopBars('0.75')).toBe(0.75);
    expect(parseLoopBars('abc')).toBeNull();
  });

  it('turns a typed tempo into bars', () => {
    expect(loopBarsForTempo(120, 1.5)).toBe(0.75);
    expect(loopBarsForTempo(120, 9)).toBe(4.5);
  });

  it('sets and clears a hand label', () => {
    const set = setSliceHitClass(three, 1, 'snare');
    expect(set[1].hitClass).toBe('snare');
    expect('hitClass' in setSliceHitClass(set, 1, undefined)[1]).toBe(false);
  });

  it('keeps a hand label only where its marker survives', () => {
    const labelled = setSliceHitClass(three, 1, 'kick');
    const carried = carryHitClasses(labelled, [slice('x', 0, 10010), slice('y', 10010, 30000)], 32);
    expect(carried[1].hitClass).toBe('kick');
    expect(carryHitClasses(labelled, [slice('x', 0, 15000), slice('y', 15000, 30000)], 32)[1].hitClass).toBeUndefined();
  });

  it('moves a marker and keeps neighbours joined', () => {
    const moved = moveSliceMarker(three, 1, 9000, RATE, 100);
    expect(moved[1].startFrame).toBe(9000);
    expect(moved[0].endFrame).toBe(9000);
  });

  it('clamps a dragged marker between its neighbours, minimum slice length apart', () => {
    const left = moveSliceMarker(three, 1, -5000, RATE, 100);
    expect(left[1].startFrame).toBe(three[0].startFrame + 100);
    expect(left[0].endFrame).toBe(left[1].startFrame);
    const right = moveSliceMarker(three, 1, 10 ** 9, RATE, 100);
    expect(right[1].startFrame).toBe(three[1].endFrame - 100);
    expect(right[2]).toBe(three[2]);
  });
});
