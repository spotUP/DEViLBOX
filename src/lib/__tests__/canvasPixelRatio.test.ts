import { describe, expect, it } from 'vitest';
import { canvasPixelRatio } from '../canvasPixelRatio';

const root = (treatments?: string) => {
  const el = document.createElement('html');
  if (treatments) el.setAttribute('data-format-treatments', treatments);
  return el;
};

describe('canvasPixelRatio', () => {
  it('modern theme keeps the device pixel ratio', () => {
    expect(canvasPixelRatio(root(), 2)).toBe(2);
    expect(canvasPixelRatio(root('bevel buttonFace'), 2)).toBe(2);
  });
  it('a pixel-grid look draws one canvas pixel per look pixel', () => {
    expect(canvasPixelRatio(root('pixelFont pixelGrid bevel'), 2)).toBe(1);
    expect(canvasPixelRatio(root('panelBevel panelFrame'), 3)).toBe(1);
  });
  it('backing size equals the layout size in a retro look', () => {
    const r = canvasPixelRatio(root('pixelGrid'), 2);
    expect([Math.round(213 * r), Math.round(64 * r)]).toEqual([213, 64]);
  });
});
