import type { CSSProperties } from 'react';

/**
 * Barrel effect for the pattern grid: a vertical alpha mask that fades the top
 * and bottom rows into the background. A CSS mask on the grid container, so the
 * WebGL worker canvas and the Canvas2D fallback both get it with no shader change.
 * `amount` (0..1) is the fraction of the grid height that fades, half per edge.
 */
export function patternEdgeFadeStyle(on: boolean, amount: number): CSSProperties | undefined {
  if (!on) return undefined;
  const edge = Math.round(Math.max(0, Math.min(1, amount)) * 50 * 100) / 100;
  if (edge === 0) return undefined;
  const mask = `linear-gradient(to bottom, transparent, black ${edge}%, black ${100 - edge}%, transparent)`;
  return { maskImage: mask, WebkitMaskImage: mask };
}
