import { describe, it, expect } from 'vitest';
import { barrelAlpha, patternEdgeFadeStyle } from '../patternEdgeFade';
import { useSettingsStore } from '@stores/useSettingsStore';

describe('patternEdgeFadeStyle', () => {
  it('adds no overlay when off or at zero', () => {
    expect(patternEdgeFadeStyle(false, 0.35, { color: '#000', blend: 'normal' })).toBeUndefined();
    expect(patternEdgeFadeStyle(true, 0, { color: '#000', blend: 'normal' })).toBeUndefined();
  });

  /** The [alpha %, position %] of every stop in the overlay gradient. */
  const stopsOf = (amount: number, blend: 'normal' | 'multiply' = 'normal'): [number, number][] => {
    const bg = String(patternEdgeFadeStyle(true, amount, { color: '#123456', blend })?.background);
    return [...bg.matchAll(/color-mix\(in srgb, #123456 ([\d.]+)%, transparent\) ([\d.]+)%/g)].map(m => [Number(m[1]), Number(m[2])]);
  };

  it.each([0.2, 0.58, 1])('is a round barrel at amount %s: full at both edges, clear only at the centre row, no flat stretch', (amount) => {
    const stops = stopsOf(amount);
    expect(stops.length).toBeGreaterThanOrEqual(9);
    const centre = (stops.length - 1) / 2;
    expect(stops[0]).toEqual([100, 0]);
    expect(stops[stops.length - 1]).toEqual([100, 100]);
    expect(stops[centre]).toEqual([0, 50]);
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i][1]).toBeGreaterThan(stops[i - 1][1]);
      // strictly falling to the centre, strictly rising after it: never two equal neighbours
      if (i <= centre) expect(stops[i][0]).toBeLessThan(stops[i - 1][0]);
      else expect(stops[i][0]).toBeGreaterThan(stops[i - 1][0]);
      expect(stops[i][0]).toBe(stops[stops.length - 1 - i][0]); // same curve above and below
    }
  });

  it('follows the cosine curve, convex from the centre out', () => {
    expect(barrelAlpha(0, 0.5)).toBe(0);
    expect(barrelAlpha(1, 0.5)).toBeCloseTo(1);
    expect(barrelAlpha(0.5, 0.5)).toBeCloseTo(1 - Math.cos(Math.PI / 4));
    expect(barrelAlpha(0.5, 1)).toBeGreaterThan(barrelAlpha(0.5, 0.2)); // a fuller barrel reaches further in
  });

  it('draws the same curve for the multiplied shadow of a light grid', () => {
    expect(stopsOf(0.58, 'multiply')).toEqual(stopsOf(0.58));
    expect(patternEdgeFadeStyle(true, 0.58, { color: '#808080', blend: 'multiply' })?.mixBlendMode).toBe('multiply');
    expect(patternEdgeFadeStyle(true, 0.58, { color: '#808080', blend: 'normal' })).not.toHaveProperty('mixBlendMode');
  });

  it('adds no overlay before the grid has drawn a frame', () => {
    expect(patternEdgeFadeStyle(true, 0.35, undefined)).toBeUndefined();
  });

  it('clamps the amount to 0..1', () => {
    expect(stopsOf(3)).toEqual(stopsOf(1));
  });

  it('defaults to off at 0.58', () => {
    const s = useSettingsStore.getState();
    expect(s.patternEdgeFade).toBe(false);
    expect(s.patternEdgeFadeAmount).toBe(0.58);
  });
});
