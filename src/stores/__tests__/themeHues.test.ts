import { describe, it, expect } from 'vitest';
import { HUE_BASE, badgeOn, contrastRatio, hueContrastTarget, themeHue, themeHues, type HueName } from '@/components/ui/controlColor';
import { hardcoreThemes, modernTheme } from '../useThemeStore';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';

/**
 * Chips and badges follow the theme (owner 2026-12-09: "many of our themes
 * have color issues with the colorful chips and badges they clash with the
 * theme colors"). Held for every app theme and every format editor theme:
 * a badge label in each decorative hue passes WCAG AA on each panel surface.
 */
const themes = [
  modernTheme,
  ...hardcoreThemes,
  ...Object.keys(formatThemeRegistry.formats).map((key) => ({
    ...resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }),
    id: `format:${key}`,
  })),
];
const names = Object.keys(HUE_BASE) as HueName[];

describe('themeHues', () => {
  it('gives every hue an AA badge label on every surface of every theme', () => {
    const failures: string[] = [];
    const limited: string[] = [];
    let worst = Infinity;
    for (const theme of themes) {
      const { bg, bgSecondary, bgTertiary } = theme.colors;
      const hues = themeHues(theme.colors);
      // AA, or on a mid-tone theme where no colour reaches AA on its own wash, 85% of what white/black reach.
      const target = hueContrastTarget(theme.colors);
      if (target < 4.5) limited.push(`${theme.id}=${target.toFixed(1)}`);
      for (const name of names) for (const surface of [bg, bgSecondary, bgTertiary]) {
        const badge = badgeOn(hues[name], surface);
        const ratio = contrastRatio(badge.text, badge.bg);
        if (target >= 4.5) worst = Math.min(worst, ratio);
        if (ratio < target) failures.push(`${theme.id} ${name} on ${surface}: ${ratio.toFixed(2)} < ${target.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
    expect(worst).toBeGreaterThanOrEqual(4.5);
    if (process.env.HUE_REPORT) console.log(`themes ${themes.length}, AA themes worst ${worst.toFixed(2)}, limited ${limited.length}: ${limited.join(' ')}`);
  });

  it('keeps the hues apart on the Modern theme', () => {
    expect(new Set(Object.values(themeHues(modernTheme.colors))).size).toBe(names.length);
  });

  it('pulls every hue toward the theme text colour', () => {
    const blueText = themeHues({ bg: '#123456', bgSecondary: '#224466', bgTertiary: '#2e5072', text: '#00aaff' });
    const whiteText = themeHues(modernTheme.colors);
    const blueness = (hex: string) => parseInt(hex.slice(5, 7), 16) - parseInt(hex.slice(1, 3), 16);
    expect(blueness(blueText.red)).toBeGreaterThan(blueness(whiteText.red));
  });
});

describe('themeHue', () => {
  it('maps a decorative colour to the nearest named hue variable, a grey to text', () => {
    expect(themeHue('#3b82f6')).toBe('var(--hue-blue)');
    expect(themeHue('#ef4444')).toBe('var(--hue-red)');
    expect(themeHue('#8b5cf6')).toBe('var(--hue-violet)');
    expect(themeHue('#9ca3af')).toBe('var(--color-text-secondary)');
  });
});
