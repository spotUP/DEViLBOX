import { describe, it, expect } from 'vitest';
import { fitChannelScale, fitAndStretchChannelWidths, MIN_FIT_SCALE } from '../channelLayout';

const LEFT = 40;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe('fitChannelScale', () => {
  it('12 channels that overflow the canvas shrink until they fit', () => {
    const mins = Array.from({ length: 12 }, () => 200);
    const s = fitChannelScale(mins, LEFT, 2000);
    expect(s).toBeLessThan(1);
    expect(s).toBeCloseTo(2000 / (LEFT + 2400), 6);
  });
  it('channels that already fit keep scale 1 by default (never enlarge)', () => {
    expect(fitChannelScale([200, 200, 200, 200], LEFT, 3000)).toBe(1);
    expect(fitChannelScale([200, 200], LEFT, LEFT + 400)).toBe(1);
  });
  // Owner 2026-12-10: Dave Lowe (4 channels) drew tiny text with wide empty sides; about 160% looked right.
  it('with a max scale, a few channels grow to fill the width, capped at the max', () => {
    expect(fitChannelScale([200, 200, 200, 200], LEFT, 1344, 2)).toBeCloseTo(1344 / 840, 9);
    expect(fitChannelScale([200, 200], LEFT, 3000, 2)).toBe(2);
    expect(fitChannelScale(Array(12).fill(200), LEFT, 2000, 2)).toBeCloseTo(2000 / (LEFT + 2400), 6);
  });
  // The raw scale has no floor; fitAndStretchChannelWidths applies MIN_FIT_SCALE.
  it('the raw scale has no font floor: 64 channels still fit, however small the text', () => {
    const mins = Array.from({ length: 64 }, () => 200);
    expect(fitChannelScale(mins, LEFT, 1000)).toBeCloseTo(1000 / (LEFT + 64 * 200), 9);
  });
  it('an unknown width or no channels returns 1', () => {
    expect(fitChannelScale([200], LEFT, 0)).toBe(1);
    expect(fitChannelScale([], LEFT, 500)).toBe(1);
  });
});

describe('fitAndStretchChannelWidths', () => {
  // Owner 2026-12-21: "the fit mode needs to stay within readable text size". Fit stops at
  // MIN_FIT_SCALE (12 px font) and the pattern scrolls; this replaces the 2026-10-20 no-floor rule.
  it('fit stops at the readable floor and scrolls when the channels cannot fit', () => {
    const mins = Array.from({ length: 7 }, () => 266);
    const out = fitAndStretchChannelWidths(mins, 96, 1125, true);
    expect(out.scale).toBe(MIN_FIT_SCALE);
    expect(out.leftEdge + sum(out.widths)).toBeGreaterThan(1125);
  });
  it('shrunk channels end inside the canvas (no horizontal scroll)', () => {
    const mins = Array.from({ length: 10 }, (_, i) => 180 + i);
    const out = fitAndStretchChannelWidths(mins, LEFT, 1700, true);
    expect(out.scale).toBeLessThan(1);
    expect(out.leftEdge + sum(out.widths)).toBeLessThanOrEqual(1700);
    expect(out.leftEdge + sum(out.widths)).toBeGreaterThan(1700 - 20);
  });
  it('fit off keeps minimum widths and scrolls, as before', () => {
    const mins = Array.from({ length: 16 }, () => 200);
    const out = fitAndStretchChannelWidths(mins, LEFT, 1500, false);
    expect(out.scale).toBe(1);
    expect(out.widths).toEqual(mins);
  });
  it('few channels keep scale 1 and the spare width is stretched', () => {
    const out = fitAndStretchChannelWidths([200, 200, 200, 200], LEFT, 1200, true);
    expect(out.scale).toBe(1);
    expect(out.leftEdge + sum(out.widths)).toBe(1200);
  });
});

describe('fit at the smallest text gives up side padding before a channel goes off screen', () => {
  // Monkey Island beside the open TFMX pattern pool: 4 shown channels of 312, 1005 px of canvas.
  const shown = [312, 0, 312, 312, 0, 312];
  const fit = (width: number, on = true) => fitAndStretchChannelWidths(shown, LEFT, width, on, 1, 1, [], MIN_FIT_SCALE, 44);
  it('every shown channel ends inside the canvas, text size unchanged', () => {
    const out = fit(1005);
    expect(out.scale).toBe(MIN_FIT_SCALE);
    expect(out.leftEdge + sum(out.widths)).toBeLessThanOrEqual(1005);
    expect(out.widths[1]).toBe(0);
    for (const w of out.widths.filter(w => w > 0)) expect(w).toBeGreaterThanOrEqual(Math.floor(312 * MIN_FIT_SCALE) - Math.floor(44 * MIN_FIT_SCALE));
  });
  it('never takes more than the padding; past that the pattern scrolls', () => {
    const out = fit(500);
    expect(out.widths[0]).toBe(Math.floor(312 * MIN_FIT_SCALE) - Math.floor(44 * MIN_FIT_SCALE));
    expect(out.leftEdge + sum(out.widths)).toBeGreaterThan(500);
  });
  it('fit off keeps the padding', () => {
    expect(fit(500, false).widths[0]).toBe(312);
  });
});

describe('fit off draws at the zoom slider scale', () => {
  const mins = [200, 200, 200];
  it('the manual scale sets scale and widths (zoom in grows, zoom out shrinks)', () => {
    const big = fitAndStretchChannelWidths(mins, LEFT, 0, false, 1.5);
    expect(big.scale).toBe(1.5);
    expect(big.widths.slice(0, 2)).toEqual([300, 300]);
    const small = fitAndStretchChannelWidths(mins, LEFT, 0, false, 0.5);
    expect(small.scale).toBe(0.5);
  });
  it('fit on ignores the manual scale', () => {
    const many = Array.from({ length: 12 }, () => 200);
    const fitted = fitAndStretchChannelWidths(many, LEFT, 2300, true, 1.5);
    expect(fitted.scale).toBeCloseTo(2300 / (LEFT + 2400), 6);
  });

  // Owner 2026-12-08: snapping bitmap looks to whole glyph steps broke fit and the zoom slider; both scale freely again.
  it('fit and zoom are never snapped to glyph steps', () => {
    const mins = [176, 176, 176, 176];
    expect(fitAndStretchChannelWidths(mins, LEFT, 0, false, 1.5).scale).toBe(1.5);
    expect(fitAndStretchChannelWidths(mins, LEFT, 0, false, 0.5).scale).toBe(0.5);
    const fitted = fitAndStretchChannelWidths(mins, LEFT, 700, true, 1);
    expect(fitted.scale).toBeCloseTo(700 / (LEFT + 704), 9);
    expect(fitted.leftEdge + sum(fitted.widths)).toBeLessThanOrEqual(700);
  });
});
