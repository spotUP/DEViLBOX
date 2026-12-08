import { describe, it, expect } from 'vitest';
import {
  PIXEL_KNOB_FRAMES as FRAMES,
  PIXEL_KNOB_INKS,
  PIXEL_KNOB_SIZE as SIZE,
  pixelKnobFrame,
  pixelKnobStripPath,
} from '../pixelKnobFrames';

const strip = (frame: readonly string[], keep: (c: string) => string) => frame.map((r) => [...r].map(keep).join(''));

describe('painted knob filmstrip', () => {
  it('has 31 frames of 15x15 palette pixels', () => {
    expect(FRAMES).toHaveLength(31);
    for (const frame of FRAMES) {
      expect(frame).toHaveLength(SIZE);
      for (const row of frame) expect(row).toMatch(/^[.ldfp]{15}$/);
    }
  });

  it('paints a different pointer in every frame on a cap that stays put', () => {
    expect(new Set(FRAMES.map((f) => f.join('\n'))).size).toBe(FRAMES.length);
    const cap = strip(FRAMES[0], (c) => (c === 'p' ? 'f' : c));
    for (const frame of FRAMES) {
      expect(strip(frame, (c) => (c === 'p' ? 'f' : c))).toEqual(cap);
      const pointer = frame.join('').split('p').length - 1;
      expect(pointer).toBeGreaterThanOrEqual(4);
      expect(pointer).toBeLessThanOrEqual(5);
    }
  });

  it('mirrors the pointer left to right around the centre frame', () => {
    const pointerOnly = (f: readonly string[]) => strip(f, (c) => (c === 'p' ? 'p' : '.'));
    FRAMES.forEach((frame, i) => {
      const mirrored = pointerOnly(FRAMES[FRAMES.length - 1 - i]).map((r) => [...r].reverse().join(''));
      expect(pointerOnly(frame)).toEqual(mirrored);
    });
  });

  it('maps the value range onto the strip', () => {
    expect([0, 0.5, 1, NaN, -1, 2].map(pixelKnobFrame)).toEqual([0, 15, 30, 0, 0, 30]);
  });

  it('covers every painted pixel exactly once across the four masks', () => {
    const painted = FRAMES.flat().join('').replace(/\./g, '').length;
    const covered = PIXEL_KNOB_INKS.flatMap((ink) => [...pixelKnobStripPath(ink).matchAll(/h(\d+)v1/g)])
      .reduce((n, m) => n + Number(m[1]), 0);
    expect(covered).toBe(painted);
  });
});
