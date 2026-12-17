import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { CONTRAST_RULES, MUTED_CONTRAST, dividerReads } from '../themeContrast';
import { hardcoreThemes, modernTheme, type Theme } from '../useThemeStore';
import { formatThemeRegistry, resolveTheme, themeInMode } from '../formatTheme';
import { colorsInMode, flipColor, flipLightness, modeFlips } from '../themeMode';

/**
 * Dark and light variants of every theme (owner 2026-12-17): the generated
 * variant of every app theme and every format editor theme is readable, and a
 * theme in its own mode is the theme itself.
 *
 *   THEME_MODE_REPORT=1 nice -n 19 npx vitest run src/stores/__tests__/themeMode.test.ts --maxWorkers=2
 */
const TOKEN_PAIRS = CONTRAST_RULES.flatMap(([fgs, bgs, min]) => fgs.flatMap((fg) => bgs.map((bg) => [fg, bg, min] as const)));

const themes: Theme[] = [
  modernTheme,
  ...hardcoreThemes,
  ...Object.keys(formatThemeRegistry.formats).map((key) => ({
    ...resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }),
    id: `format:${key}`,
  })),
];
const MODES = ['dark', 'light'] as const;
const lightness = (color: string) => contrastRatio(color, '#000000');

describe('theme dark / light mode', () => {
  it('keeps every token pair readable in every theme in both modes', () => {
    const seen = new Set<string>();
    const report: string[] = [];
    let generated = 0;
    for (const theme of themes) for (const mode of MODES) {
      const { colors } = themeInMode(theme, mode);
      const signature = JSON.stringify(colors);
      if (seen.has(signature)) continue;
      seen.add(signature);
      if (colors !== theme.colors) generated++;
      const failures = TOKEN_PAIRS.flatMap(([fg, bg, min]) => {
        const [f, b] = [colors[fg], colors[bg]];
        if (f === undefined || b === undefined) return [];
        const ratio = contrastRatio(f, b);
        return ratio < min ? [`${fg} ${f} on ${bg} ${b}: ${ratio.toFixed(2)} < ${min}`] : [];
      });
      for (const key of ['cellAccent', 'cellSlide'] as const) for (const row of [colors.trackerRowEven, colors.trackerRowOdd]) {
        if (colors !== theme.colors && contrastRatio(colors[key], row) < MUTED_CONTRAST) failures.push(`${key} ${colors[key]} on row ${row}`);
      }
      if (!dividerReads(colors)) failures.push(`border ${colors.border}: neither an outline nor a recessed divider`);
      if (failures.length) report.push(`${theme.id} ${mode} (${failures.length})\n  ${failures.join('\n  ')}`);
    }
    if (process.env.THEME_MODE_REPORT) console.log(`looks ${seen.size}, generated ${generated}, failing ${report.length}\n${report.join('\n')}`);
    expect(generated).toBeGreaterThan(0);
    expect(report).toEqual([]);
  });

  it('puts both regions of every theme in the asked mode', () => {
    for (const theme of themes) for (const mode of MODES) {
      const { colors } = themeInMode(theme, mode);
      expect(modeFlips(colors, mode), `${theme.id} ${mode}`).toEqual({ chrome: false, grid: false });
    }
  });

  it('never changes a theme at its own mode or at "original"', () => {
    for (const theme of themes) {
      expect(themeInMode(theme, 'original')).toBe(theme);
      const flips = MODES.map((mode) => modeFlips(theme.colors, mode));
      // Each region is native to exactly one of the two modes.
      expect(flips[0].chrome).not.toBe(flips[1].chrome);
      expect(flips[0].grid).not.toBe(flips[1].grid);
      for (const [i, mode] of MODES.entries()) if (!flips[i].chrome && !flips[i].grid) expect(themeInMode(theme, mode)).toBe(theme);
    }
    expect(themeInMode(modernTheme, 'dark')).toBe(modernTheme);
  });

  it('returns one stable object per theme and mode', () => {
    expect(themeInMode(modernTheme, 'light')).toBe(themeInMode(modernTheme, 'light'));
  });
});

describe('mode derivation', () => {
  it('mirrors lightness with a curve that is its own inverse', () => {
    for (const L of [0, 0.16, 0.5, 0.9, 1]) expect(flipLightness(flipLightness(L))).toBeCloseTo(L, 6);
    expect(flipLightness(0.16)).toBeGreaterThan(0.93); // a dark surface lands near white
    expect(flipColor('#000000')).toBe('#ffffff');
    expect(flipColor('#ffffff')).toBe('#000000');
  });

  it('keeps hue, alpha and non-colours', () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(flipColor('#ff8800').slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(g); // still orange: red over green over blue
    expect(g).toBeGreaterThan(b);
    expect(flipColor('#FF880066')).toMatch(/^#[0-9a-f]{6}66$/);
    expect(flipColor('rgba(255, 136, 0, 0.35)')).toMatch(/^rgba\(\d+, \d+, \d+, 0\.35\)$/);
    expect(flipColor("'Topaz8', monospace")).toBe("'Topaz8', monospace");
  });

  it('gives Modern a light variant: light surfaces, dark text, the amber accent hue', () => {
    const light = colorsInMode(modernTheme.colors, 'light');
    expect(lightness(light.bg)).toBeGreaterThan(lightness(light.text));
    expect(contrastRatio(light.text, light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(lightness(light.trackerRowEven)).toBeGreaterThan(lightness(light.cellNote));
    expect(light.pianoKeyColors).toBe(modernTheme.colors.pianoKeyColors);
    expect(light.fontFamily).toBe(modernTheme.colors.fontFamily);
  });
});
