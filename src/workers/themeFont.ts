/**
 * Grid font of a theme inside a render worker: one place for both grid workers
 * (tracker-render and readonly-pattern), so the face a glyph scale draws with is decided once.
 */
import type { ThemeSnapshot } from '../engine/renderer/worker-types';

/** Per face: who waits for it, or null once it is there. On the page several views share this. */
const fontWaiters = new Map<string, Array<() => void> | null>();
/**
 * Faces asked for here that are not there yet (still loading, or failed). Their name must not reach a canvas:
 * a Chromium worker that has drawn text with a family name before that face was added to its fonts goes on drawing
 * the fallback for that name, also after the face is added (measured 2027-01-01 in a bare worker: same hash as
 * plain monospace at once and 300 ms later, in any spelling; without the early draw the face is drawn at once).
 * Which of the grid's workers drew first decided the font, so the same song came up in the bitmap face on one
 * load and in the fallback on the next.
 */
const notYet = new Set<string>();
const faceName = (family: string): string => family.split(',')[0].replace(/['"]/g, '').trim();
/** The page itself may have the face from its stylesheet before the load here has answered. */
function pageHasIt(name: string): boolean {
  try { return typeof document !== 'undefined' && document.fonts.check(`16px "${name}"`) && [...document.fonts].some((f) => faceName(f.family) === name && f.status === 'loaded'); } catch { return false; }
}
const waitingThemes = new WeakMap<ThemeSnapshot, ThemeSnapshot>();
/** `t`, or while a face of its grid family is not there the same theme with that face's name left out of the family. */
function drawable(t: ThemeSnapshot): ThemeSnapshot {
  if (!t.font) return t;
  const names = t.font.family.split(',');
  const there = names.filter((n) => { const name = faceName(n); return !notYet.has(name) || pageHasIt(name); });
  if (there.length === names.length) return t;
  const family = there.map((n) => n.trim()).join(', ') || 'monospace';
  let waiting = waitingThemes.get(t);
  if (!waiting || waiting.font?.family !== family) {
    waiting = { ...t, font: { ...t.font, family } };
    waitingThemes.set(t, waiting);
  }
  return waiting;
}

/** A worker cannot see the document's fonts: register the theme's grid faces here (the page's own when it draws itself), then call `onLoaded`. */
export function loadThemeFonts(t: ThemeSnapshot | null, onLoaded: () => void): void {
  for (const font of [t?.font, t?.font?.big]) {
    const url = font?.url;
    if (!font || !url) continue;
    const waiting = fontWaiters.get(url);
    if (waiting !== undefined) { waiting?.push(onLoaded); continue; }
    const waiters = [onLoaded];
    fontWaiters.set(url, waiters);
    const name = faceName(font.family);
    notYet.add(name);
    new FontFace(name, `url(${url})`).load().then((face) => {
      (typeof document === 'undefined' ? self : document).fonts.add(face);
      notYet.delete(name);
      fontWaiters.set(url, null);
      for (const done of waiters) done();
    }).catch(() => { fontWaiters.delete(url); });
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
 * While the chosen face is still loading its name is left out of the family (see `notYet`); the theme that comes
 * back once it is there is another object with another family, so the renderer draws its glyphs again.
 */
export function themeAtScale(t: ThemeSnapshot, deviceScale: number): ThemeSnapshot {
  const big = t.font?.big;
  if (!t.font || !big || Math.round(deviceScale * t.font.sizePx / t.font.cellPx) % 2 !== 0) return drawable(t);
  if (bigThemeOf !== t) { bigThemeOf = t; bigTheme = { ...t, font: { ...t.font, family: big.family } }; }
  return drawable(bigTheme!);
}
