import { describe, it, expect } from 'vitest';
import { fitChannelScale, fitAndStretchChannelWidths, channelPad, channelAreaWidth, CHANNEL_PAD } from '../channelLayout';

const LEFT = 40;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

describe('fitChannelScale', () => {
  it('12 channels that overflow the canvas shrink until they fit', () => {
    const mins = Array.from({ length: 12 }, () => 200);
    const s = fitChannelScale(mins, LEFT, 2000);
    expect(s).toBeLessThan(1);
    expect(s).toBeCloseTo(2000 / (LEFT + 2400), 6);
  });
  it('channels that already fit keep scale 1 (never enlarge)', () => {
    expect(fitChannelScale([200, 200, 200, 200], LEFT, 3000)).toBe(1);
    expect(fitChannelScale([200, 200], LEFT, LEFT + 400)).toBe(1);
  });
  it('has no font floor: 64 channels still fit, however small the text', () => {
    const mins = Array.from({ length: 64 }, () => 200);
    expect(fitChannelScale(mins, LEFT, 1000)).toBeCloseTo(1000 / (LEFT + 64 * 200), 9);
  });
  it('an unknown width or no channels returns 1', () => {
    expect(fitChannelScale([200], LEFT, 0)).toBe(1);
    expect(fitChannelScale([], LEFT, 500)).toBe(1);
  });
});

describe('fitAndStretchChannelWidths', () => {
  // Owner 2026-10-20: "the fit button in the pattern view half works, the last channel is not fully visible".
  // Measured in the app: 7 channels of 266 px plus a 96 px left edge in a 1125 px editor need scale ~0.58;
  // the old 10 px font floor (scale 0.714) stopped short and the last channel hung off the right edge.
  it('the measured 7-channel song ends inside the 1125 px editor', () => {
    const mins = Array.from({ length: 7 }, () => 266);
    const out = fitAndStretchChannelWidths(mins, 96, 1125, true);
    expect(out.scale).toBeLessThan(10 / 14);
    expect(out.leftEdge + sum(out.widths)).toBeLessThanOrEqual(1125);
  });
  it('shrunk channels end inside the canvas (no horizontal scroll)', () => {
    const mins = Array.from({ length: 10 }, (_, i) => 180 + i);
    const out = fitAndStretchChannelWidths(mins, LEFT, 1500, true);
    expect(out.scale).toBeLessThan(1);
    expect(out.leftEdge + sum(out.widths)).toBeLessThanOrEqual(1500);
    expect(out.leftEdge + sum(out.widths)).toBeGreaterThan(1500 - 20);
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
    const fitted = fitAndStretchChannelWidths(many, LEFT, 2000, true, 1.5);
    expect(fitted.scale).toBeCloseTo(2000 / (LEFT + 2400), 6);
  });

  it('cell steps (bitmap font): scale is k * step, padding is not scaled', () => {
    const mins = [176, 176, 176, 176]; // 116 content + 60 pad
    const cell = { step: 0.8, pad: 60 };
    const need2 = Math.floor(LEFT * 1.6) + 4 * (Math.floor(116 * 1.6) + 60);
    const two = fitAndStretchChannelWidths(mins, LEFT, need2, true, 1, cell);
    expect(two.scale).toBeCloseTo(1.6, 9);
    expect(two.widths).toEqual([245, 245, 245, 245]);
    expect(fitAndStretchChannelWidths(mins, LEFT, need2 - 1, true, 1, cell).scale).toBeCloseTo(0.8, 9);
    expect(fitAndStretchChannelWidths(mins, LEFT, 200, true, 1, cell).scale).toBeCloseTo(0.8, 9); // never below one step
    expect(fitAndStretchChannelWidths(mins, LEFT, 4000, true, 1, cell).scale).toBeGreaterThan(2); // no cap at 2
    expect(fitAndStretchChannelWidths(mins, LEFT, 0, false, 1, cell).scale).toBeCloseTo(0.8, 9);
    expect(fitAndStretchChannelWidths(mins, LEFT, 0, false, 1.5, cell).scale).toBeCloseTo(1.6, 9);
    expect(fitAndStretchChannelWidths(mins, LEFT, 0, false, 0.2, cell).scale).toBeCloseTo(0.8, 9);
    expect(fitAndStretchChannelWidths([0, 176], LEFT, 0, false, 1.5, cell).widths[0]).toBe(0); // hidden stays hidden
  });

  // Owner 2026-12-07: a 4-channel MOD in the ProTracker 2.3 look fell back to 8 px glyphs in a 1018 px canvas.
  it('bitmap look: 4 channels draw 16 px glyphs in the measured 1018 px canvas, with and without Add Channel', () => {
    const step = 0.8; // 8 px font cell / 10 layout units
    const pad = channelPad(step);
    expect(channelPad(0)).toBe(CHANNEL_PAD); // other looks keep their padding
    const mins = [116 + pad, 116 + pad, 116 + pad, 116 + pad];
    for (const addChannel of [false, true]) {
      const width = channelAreaWidth(1018, addChannel);
      const out = fitAndStretchChannelWidths(mins, LEFT, width, true, 1, { step, pad });
      expect(out.scale).toBeCloseTo(1.6, 9);
      expect(out.leftEdge + sum(out.widths)).toBeLessThanOrEqual(width);
    }
    // The old 60 px padding is what missed: it stayed at one step.
    expect(fitAndStretchChannelWidths([176, 176, 176, 176], LEFT, 1018, true, 1, { step, pad: CHANNEL_PAD }).scale).toBeCloseTo(0.8, 9);
  });
});
