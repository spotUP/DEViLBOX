/**
 * Without WebGL2 Chrome rasters and composites every frame on the CPU (owner 2026-12-29: 150 % CPU while a song
 * plays): the pattern grid and the meters draw on the same 60 frames a second, not on 120.
 */
import { describe, expect, it } from 'vitest';
import { isSixtyFrame } from '../sixtyFrames';

const taken = (start: number, hz: number, jitter = 0): number => {
  let n = 0;
  for (let f = 0; f < hz; f++) if (isSixtyFrame(start + f * (1000 / hz) + ((f % 3) - 1) * jitter)) n++;
  return n;
};

describe('isSixtyFrame', () => {
  it('takes every second frame of a 120 Hz display, also with jitter', () => {
    expect(taken(10_000, 120)).toBe(60);
    expect(taken(20_000, 120, 0.4)).toBe(60);
  });
  it('takes every frame of a 60 Hz and a 50 Hz display, also with jitter', () => {
    expect(taken(30_000, 60, 0.4)).toBe(60);
    expect(taken(40_000, 50, 0.4)).toBe(50);
  });
  it('gives every caller of one frame the same answer', () => {
    expect([isSixtyFrame(50_000), isSixtyFrame(50_000), isSixtyFrame(50_008.3), isSixtyFrame(50_008.3), isSixtyFrame(50_016.7), isSixtyFrame(50_016.7)])
      .toEqual([true, true, false, false, true, true]);
  });
});
