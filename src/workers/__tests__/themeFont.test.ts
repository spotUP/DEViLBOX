import { describe, it, expect } from 'vitest';
import { themeAtScale } from '../themeFont';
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
    for (const worker of ['tracker-render.worker.ts', 'readonly-pattern.worker.ts']) {
      expect(readFileSync(resolve(process.cwd(), 'src/workers', worker), 'utf8')).toMatch(/themeAtScale\(theme, (dpr \* scale|deviceScale)\)/);
    }
  });
  it('wakes the idle frame loop when a grid face finishes loading, in both grid workers', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    for (const worker of ['tracker-render.worker.ts', 'readonly-pattern.worker.ts']) {
      const src = readFileSync(resolve(process.cwd(), 'src/workers', worker), 'utf8');
      const call = src.slice(src.lastIndexOf('loadThemeFonts('));
      expect(call.slice(0, call.indexOf('});'))).toContain('frameLoop?.wake()');
    }
  });
});
