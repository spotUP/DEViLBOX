import { describe, it, expect, vi } from 'vitest';
import { loadThemeFonts, themeAtScale } from '../themeFont';
import type { ThemeSnapshot } from '../../engine/renderer/worker-types';

const font = { family: "'PT2', monospace", sizePx: 10, cellPx: 8, url: '/fonts/pt2.ttf', big: { family: "'PT2Big', 'PT2', monospace", url: '/fonts/pt2-big.ttf' } };
const theme = { font } as ThemeSnapshot;

describe('themeAtScale', () => {
  it('draws glyph scale 2 with the redrawn big face, glyph scale 1 with the base face', () => {
    expect(themeAtScale(theme, 1.6).font?.family).toBe(font.big.family);
    expect(themeAtScale(theme, 0.8)).toBe(theme);
  });
  it('counts device pixels: layout scale 0.8 on a 2x screen is glyph scale 2', () => {
    expect(themeAtScale(theme, 2 * 0.8).font?.family).toBe(font.big.family);
  });
  it('leaves a theme without a big face alone', () => {
    const plain = { font: { ...font, big: undefined } } as ThemeSnapshot;
    expect(themeAtScale(plain, 1.6)).toBe(plain);
  });
  it('is the one face choice of both grid workers', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    for (const worker of ['tracker-render.worker.ts', 'readonlyPatternView.ts']) {
      expect(readFileSync(resolve(process.cwd(), 'src/workers', worker), 'utf8')).toMatch(/themeAtScale\(theme, (dpr \* scale|deviceScale)\)/);
    }
  });
  it('wakes the idle frame loop when a grid face finishes loading, in both grid workers', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    for (const worker of ['tracker-render.worker.ts', 'readonlyPatternView.ts']) {
      const src = readFileSync(resolve(process.cwd(), 'src/workers', worker), 'utf8');
      const call = src.slice(src.lastIndexOf('loadThemeFonts('));
      expect(call.slice(0, call.indexOf('});'))).toContain('frameLoop?.wake()');
    }
  });
  it('tells every view on the page that the face is there, also one that asked while it was loading', async () => {
    vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
    const target = typeof document === 'undefined' ? self : document;
    Object.defineProperty(target, 'fonts', { value: { add: vi.fn() }, configurable: true });
    const first = vi.fn(), second = vi.fn();
    const one = { font: { ...font, big: undefined } } as ThemeSnapshot;
    loadThemeFonts(one, first);
    loadThemeFonts(one, second);
    await new Promise((r) => setTimeout(r, 0));
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    vi.unstubAllGlobals();
  });
  /**
   * Measured 2027-01-01, AHX look, four loads of one song in headless Chromium: three came up in the fallback
   * face and one in Topaz. A bare worker gave the cause: text drawn with a family name before that face is added
   * to the worker's fonts stays in the fallback for good. So the name is kept from the canvas until the face is there.
   */
  it('keeps a face that is still loading out of the family the grid draws with, and names it once it is there', async () => {
    let arrive: Array<() => void> = [];
    vi.stubGlobal('FontFace', class { load() { return new Promise((r) => { arrive.push(() => r(this)); }); } });
    const target = typeof document === 'undefined' ? self : document;
    Object.defineProperty(target, 'fonts', { value: { add: vi.fn(), check: () => false, [Symbol.iterator]: function* () {} }, configurable: true });
    const topaz = { family: "'TopazZz', monospace", sizePx: 10, cellPx: 16, url: '/fonts/topaz-zz.ttf', big: { family: "'BigZz', 'TopazZz', monospace", url: '/fonts/big-zz.ttf' } };
    const look = { font: topaz } as ThemeSnapshot;
    const loaded = vi.fn();
    loadThemeFonts(look, loaded);

    // glyph scale 1: the base face; glyph scale 2 (cell 16, size 10, device scale 3.2): the big one
    const waiting = themeAtScale(look, 1.7);
    expect(waiting.font?.family).toBe('monospace');
    expect(themeAtScale(look, 1.7)).toBe(waiting);
    // the big face's family names the base face behind it: neither is there, neither is named
    expect(themeAtScale(look, 3.2).font?.family).toBe('monospace');

    arrive[0]();
    await new Promise((r) => setTimeout(r, 0));
    expect(loaded).toHaveBeenCalledTimes(1);
    // the base face is there: the theme itself, another object than the waiting one, so the glyphs are drawn again
    expect(themeAtScale(look, 1.7)).toBe(look);
    // the big face is not: it still stays unnamed, the base face behind it may be named now
    expect(themeAtScale(look, 3.2).font?.family).toBe("'TopazZz', monospace");

    arrive[1]();
    await new Promise((r) => setTimeout(r, 0));
    expect(themeAtScale(look, 3.2).font?.family).toBe(topaz.big.family);
    arrive = [];
    vi.unstubAllGlobals();
  });
});
