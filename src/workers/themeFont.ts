/**
 * Grid font of a theme inside a render worker: one place for both grid workers
 * (tracker-render and readonly-pattern), so the face a glyph scale draws with is decided once.
 */
import type { ThemeSnapshot } from '../engine/renderer/worker-types';

const loadedFontUrls = new Set<string>();
/** A worker cannot see the document's fonts: register the theme's grid faces here, then call `onLoaded`. */
export function loadThemeFonts(t: ThemeSnapshot | null, onLoaded: () => void): void {
  for (const font of [t?.font, t?.font?.big]) {
    const url = font?.url;
    if (!font || !url || loadedFontUrls.has(url)) continue;
    loadedFontUrls.add(url);
    const name = font.family.split(',')[0].replace(/['"]/g, '').trim();
    new FontFace(name, `url(${url})`).load().then((face) => {
      self.fonts.add(face);
      onLoaded();
    }).catch(() => { loadedFontUrls.delete(url); });
  }
}

let bigThemeOf: ThemeSnapshot | null = null;
let bigTheme: ThemeSnapshot | null = null;
/**
 * At an even glyph scale a bitmap font would draw each font pixel as a 2x2 block. A theme
 * with a redrawn face (font.big: same metrics, twice the pixels) draws that one instead,
 * so one font pixel stays one screen pixel. Odd scales keep the 1x face (whole blocks).
 * `deviceScale`: device pixels per CSS pixel the grid is drawn at, dpr times layout scale
 * (glyph scale = deviceScale * sizePx / cellPx). Without dpr a retina screen drew the 1x face doubled.
 */
export function themeAtScale(t: ThemeSnapshot, deviceScale: number): ThemeSnapshot {
  const big = t.font?.big;
  if (!t.font || !big || Math.round(deviceScale * t.font.sizePx / t.font.cellPx) % 2 !== 0) return t;
  if (bigThemeOf !== t) { bigThemeOf = t; bigTheme = { ...t, font: { ...t.font, family: big.family } }; }
  return bigTheme!;
}
