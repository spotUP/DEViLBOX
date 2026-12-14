/**
 * Canvas backing-store pixels per CSS (layout) pixel.
 *
 * Modern theme: the device pixel ratio, so canvases stay sharp on retina screens.
 * Retro looks (owner 2026-12-14: "the retro themes audio visualizers are hires, make them use the
 * pixel grid and same size pixels as the themes"): 1. Inside a retro look one layout px is one look
 * pixel (`pixelGrid` zooms the page by the integer --ft-px; ProTracker 2.3 `panelBevel` draws at one
 * CSS px per Amiga pixel), so one canvas px per layout px lands every drawn pixel on the theme's grid;
 * card-look.css scales the canvas up `pixelated`.
 */
export const RETRO_PIXEL_LOOK = '[data-format-treatments~="pixelGrid"], [data-format-treatments~="panelBevel"]';

export const isRetroPixelLook = (root: Element | null = typeof document !== 'undefined' ? document.documentElement : null): boolean =>
  !!root?.matches(RETRO_PIXEL_LOOK);

export const canvasPixelRatio = (
  root: Element | null = typeof document !== 'undefined' ? document.documentElement : null,
  dpr: number = (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
): number => (isRetroPixelLook(root) ? 1 : dpr);
