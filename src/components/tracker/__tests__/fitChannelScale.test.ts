import { describe, it, expect } from 'vitest';
import { ZOOM_MAX_PERCENT, ZOOM_MIN_PERCENT } from '@/lib/tracker/patternZoom';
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

  // Owner 2026-12-07: "the protracker theme dont use the new big font and when i pull the pattern editor zoom the font gets smaller".
  // On a canvas of 1272 px or more, fit picked k = 3: 24 px glyphs from the 1x face, shown as 200% on the slider;
  // any slider value then rounded to k = 2.
  it('bitmap look: a wide canvas stays at 16 px glyphs, and no zoom step up draws smaller text', () => {
    const cell = { step: 0.8, pad: channelPad(0.8) };
    const mins = [116 + cell.pad, 116 + cell.pad, 116 + cell.pad, 116 + cell.pad];
    for (const width of [1018, 1272, 1684, 4000]) {
      const fitted = fitAndStretchChannelWidths(mins, LEFT, width, true, 1, cell).scale;
      expect(fitted).toBeCloseTo(1.6, 9); // 2 x 8 px: the redrawn 16 px face
      // Touching the slider hands over at the percent it shows; pulling up from there never shrinks.
      let prev = fitted;
      for (let percent = Math.min(ZOOM_MAX_PERCENT, Math.round(fitted * 100)); percent <= ZOOM_MAX_PERCENT; percent++) {
        const s = fitAndStretchChannelWidths(mins, LEFT, width, false, percent / 100, cell).scale;
        expect(s).toBeGreaterThanOrEqual(prev);
        expect(Math.abs(s / cell.step - Math.round(s / cell.step))).toBeLessThan(1e-9); // whole glyph scale
        prev = s;
      }
    }
    // The whole slider range rises in whole steps: 8 px, then 16 px.
    const steps = [];
    for (let percent = ZOOM_MIN_PERCENT; percent <= ZOOM_MAX_PERCENT; percent++) steps.push(Math.round(fitAndStretchChannelWidths(mins, LEFT, 0, false, percent / 100, cell).scale / cell.step));
    expect([...new Set(steps)]).toEqual([1, 2]);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
  });
});
