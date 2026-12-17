import type { CSSProperties } from 'react';
import type { EdgeFade } from '@stores/themeMode';

/** Gradient stops per half of the grid; the curve is drawn as this many straight pieces each side of the centre. */
const HALF_STOPS = 8;

/**
 * How strongly the fade covers the grid at distance `d` from the centre row (0 = centre, 1 = top or bottom
 * edge): a cosine barrel, 1 at the edge, easing to 0 only at the centre, with no flat stretch between.
 * `amount` (0..1) is the fullness of the barrel: 0.5 is the plain cosine, more reaches further into the
 * middle rows, less keeps the shade near the edges.
 */
export function barrelAlpha(d: number, amount: number): number {
  return Math.pow(1 - Math.cos((Math.PI / 2) * d), 1 / (2 * amount));
}

/**
 * Barrel effect for the pattern grid: one overlay gradient over the whole grid height, curved like the side
 * of a cylinder (`barrelAlpha`), in the colour and blend `edgeFade` (themeMode) picks: the grid's
 * own background on a dark grid, a multiplied shadow on a light one (text and
 * row darken together and keep their contrast). An overlay, not a CSS mask:
 * a mask makes the edges transparent and the panel behind the grid shows
 * through (bright on light-chrome themes). Works the same for the WebGL worker
 * canvas and the Canvas2D fallback.
 */
export function patternEdgeFadeStyle(on: boolean, amount: number, fade: EdgeFade | undefined): CSSProperties | undefined {
  if (!on || !fade) return undefined; // no colour: the grid has drawn no frame yet
  const fullness = Math.max(0, Math.min(1, amount));
  if (fullness === 0) return undefined;
  const stops: string[] = [];
  for (let i = -HALF_STOPS; i <= HALF_STOPS; i++) {
    const alpha = Math.round(barrelAlpha(Math.abs(i) / HALF_STOPS, fullness) * 10000) / 100;
    const at = Math.round(((i + HALF_STOPS) / (2 * HALF_STOPS)) * 10000) / 100;
    stops.push(`color-mix(in srgb, ${fade.color} ${alpha}%, transparent) ${at}%`);
  }
  const background = `linear-gradient(to bottom, ${stops.join(', ')})`;
  return fade.blend === 'multiply' ? { background, mixBlendMode: 'multiply' } : { background };
}
