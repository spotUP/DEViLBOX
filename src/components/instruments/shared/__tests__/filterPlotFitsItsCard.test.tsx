/**
 * The filter plot was drawn at its fixed width (300 px in Space Laser and Synare) whatever the card it sat in:
 * in a 238 px card of a two-column panel it lay over the next card. With `fitWidth` it is drawn as wide as
 * its box, never wider than `width`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { FilterFrequencyResponse } from '../FilterFrequencyResponse';

let boxWidth = 0;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const width = this.hasAttribute('data-fits-width') ? boxWidth : 0;
    return { width, height: 0, top: 0, left: 0, right: width, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  });
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** The width the plot is drawn at: the component sets it on the canvas before it asks for a context. */
const drawnWidth = (fitWidth: boolean): number => {
  const widths: number[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return {
      scale: () => {}, fillRect: () => {}, clearRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
      stroke: () => {}, fill: () => {}, closePath: () => {}, fillText: () => {}, setLineDash: () => {}, save: () => {},
      restore: () => {}, createLinearGradient: () => ({ addColorStop: () => {} }), strokeRect: () => {}, arc: () => {},
      get canvas() { return null; },
    } as unknown as CanvasRenderingContext2D;
  } as never);
  const { container } = render(<FilterFrequencyResponse cutoff={0.5} resonance={0.2} width={300} height={56} fitWidth={fitWidth} />);
  const canvas = container.querySelector('canvas')!;
  widths.push(parseFloat(canvas.style.width));
  return widths[0];
};

describe('filter plot in a narrow card', () => {
  it('is as wide as its box when the box is narrower than its width', () => {
    boxWidth = 220;
    // 2 px for the canvas's own border
    expect(drawnWidth(true)).toBe(218);
  });

  it('is never wider than its width', () => {
    boxWidth = 900;
    expect(drawnWidth(true)).toBe(300);
  });

  it('keeps its fixed width where the mode is not asked for', () => {
    boxWidth = 220;
    expect(drawnWidth(false)).toBe(300);
  });
});
