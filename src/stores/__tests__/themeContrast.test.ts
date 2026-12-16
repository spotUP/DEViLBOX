import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { CONTRAST_RULES, MUTED_CONTRAST, TEXT_CONTRAST, laneCurveColors, readableColors } from '../themeContrast';
import { hardcoreThemes, modernTheme, type ThemeColors } from '../useThemeStore';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';

/**
 * Every text-on-surface pair the token classes allow is readable in every app
 * theme and every format editor theme (owner 2026-12-10: "fix color contrast
 * issues in all themes"). WCAG ratios: 4.5 body text, 3 muted text, 1.5 for a
 * border to stay visible on its surface.
 *
 *   THEME_CONTRAST_REPORT=1 nice -n 19 npx vitest run src/stores/__tests__/themeContrast.test.ts --maxWorkers=2
 */
const TOKEN_PAIRS = CONTRAST_RULES.flatMap(([fgs, bgs, min]) => fgs.flatMap((fg) => bgs.map((bg) => [fg, bg, min] as const)));

const themes = [
  modernTheme,
  ...hardcoreThemes,
  ...Object.keys(formatThemeRegistry.formats).map((key) => ({
    ...resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }),
    id: `format:${key}`,
  })),
];

function failuresOf(colors: ThemeColors): string[] {
  return TOKEN_PAIRS.flatMap(([fg, bg, min]) => {
    // Optional pattern-grid roles (trackerNote, trackerLineNumber, ...) are unset in user themes.
    const [f, b] = [colors[fg], colors[bg]];
    if (f === undefined || b === undefined) return [];
    const ratio = contrastRatio(f, b);
    return ratio < min ? [`${fg} ${colors[fg]} on ${bg} ${colors[bg]}: ${ratio.toFixed(2)} < ${min}`] : [];
  });
}

describe('theme contrast', () => {
  it('keeps every token pair readable in every theme', () => {
    // Formats sharing one look report once, under the first key.
    const seen = new Set<string>();
    const report: string[] = [];
    for (const theme of themes) {
      const signature = JSON.stringify(TOKEN_PAIRS.map(([fg, bg]) => [theme.colors[fg], theme.colors[bg]]));
      if (seen.has(signature)) continue;
      seen.add(signature);
      const failures = failuresOf(theme.colors);
      if (failures.length) report.push(`${theme.id} (${failures.length})\n  ${failures.join('\n  ')}`);
    }
    if (process.env.THEME_CONTRAST_REPORT) console.log(`looks ${seen.size}, failing ${report.length}\n${report.join('\n')}`);
    expect(report).toEqual([]);
  });

  it('leaves a readable theme untouched', () => {
    for (const theme of [modernTheme, ...hardcoreThemes]) expect(readableColors(theme.colors)).toEqual(theme.colors);
  });

  it('keeps automation lane curves visible on the tracker rows in every theme', () => {
    // ProTracker 2.3: accents #1e1e1e (read on grey panels) over a #000000 grid.
    const report = themes.flatMap((theme) => {
      const lanes = laneCurveColors(theme.colors);
      return [lanes.global, lanes.dub].flatMap((color) => [theme.colors.trackerRowEven, theme.colors.trackerRowOdd]
        .filter((row) => contrastRatio(color, row) < MUTED_CONTRAST)
        .map((row) => `${theme.id}: ${color} on ${row}`));
    });
    expect(report).toEqual([]);
  });

  it('keeps the danger button label readable', () => {
    // .btn-danger is theme-independent: white on #dc2626, hover #b91c1c.
    expect(contrastRatio('#ffffff', '#dc2626')).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    expect(contrastRatio('#ffffff', '#b91c1c')).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });
});
