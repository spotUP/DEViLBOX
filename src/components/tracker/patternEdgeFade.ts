import type { CSSProperties } from 'react';
import type { EdgeFade } from '@stores/themeMode';

/**
 * Barrel effect for the pattern grid: an overlay gradient over the top and
 * bottom rows, in the colour and blend `edgeFade` (themeMode) picks: the grid's
 * own background on a dark grid, a multiplied shadow on a light one (text and
 * row darken together and keep their contrast). An overlay, not a CSS mask:
 * a mask makes the edges transparent and the panel behind the grid shows
 * through (bright on light-chrome themes). Works the same for the WebGL worker
 * canvas and the Canvas2D fallback.
 * `amount` (0..1) is the fraction of the grid height that fades, half per edge.
 */
export function patternEdgeFadeStyle(on: boolean, amount: number, fade: EdgeFade | undefined): CSSProperties | undefined {
  if (!on || !fade) return undefined; // no colour: the grid has drawn no frame yet
  const edge = Math.round(Math.max(0, Math.min(1, amount)) * 50 * 100) / 100;
  if (edge === 0) return undefined;
  const background = `linear-gradient(to bottom, ${fade.color}, transparent ${edge}%, transparent ${100 - edge}%, ${fade.color})`;
  return fade.blend === 'multiply' ? { background, mixBlendMode: 'multiply' } : { background };
}
