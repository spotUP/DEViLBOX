import type { CSSProperties } from 'react';

/**
 * Barrel effect for the pattern grid: an overlay gradient in the grid's own
 * background colour over the top and bottom rows. An overlay, not a CSS mask:
 * a mask makes the edges transparent and the panel behind the grid shows
 * through (bright on light-chrome themes). Works the same for the WebGL worker
 * canvas and the Canvas2D fallback.
 * `amount` (0..1) is the fraction of the grid height that fades, half per edge.
 */
export function patternEdgeFadeStyle(on: boolean, amount: number, bg: string | undefined): CSSProperties | undefined {
  if (!on || !bg) return undefined; // no colour: the grid has drawn no frame yet
  const edge = Math.round(Math.max(0, Math.min(1, amount)) * 50 * 100) / 100;
  if (edge === 0) return undefined;
  return {
    background: `linear-gradient(to bottom, ${bg}, transparent ${edge}%, transparent ${100 - edge}%, ${bg})`,
  };
}
