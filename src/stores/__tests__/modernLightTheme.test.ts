import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme } from '../formatTheme';
import { isDefaultLook, modernLightTheme, modernTheme, themes, useThemeStore } from '../useThemeStore';

// SETTINGS-MODERN-DARK-LIGHT (owner 2026-12-21): two Modern themes in the picker instead of a mode switch.
describe('Modern Dark and Modern Light', () => {
  it('are both in the theme list, one dark and one light', () => {
    expect(themes.map((t) => t.name)).toEqual(['Modern Dark', 'Modern Light', 'Custom']);
    expect(contrastRatio(modernTheme.colors.bg, '#000000')).toBeLessThan(2);
    expect(contrastRatio(modernLightTheme.colors.bg, '#ffffff')).toBeLessThan(2);
    expect(contrastRatio(modernLightTheme.colors.text, modernLightTheme.colors.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('Modern Light is the default look too: colours applied, proportional labels, instrument icons', () => {
    const s = useThemeStore.getState();
    s.setActiveFormat(null);
    s.setTheme(modernLightTheme.id);
    const css = document.documentElement.style;
    expect(useThemeStore.getState().getCurrentTheme()).toBe(modernLightTheme);
    expect(css.getPropertyValue('--color-bg')).toBe(modernLightTheme.colors.bg);
    expect(css.getPropertyValue('--theme-font-mono')).toContain('Inter');
    expect(isDefaultLook(useThemeStore.getState())).toBe(true);
    s.setTheme('modern');
  });

  it('a format theme reads as well over Modern Light as over Modern Dark', () => {
    const registry = pt23LookRegistry();
    const worse: string[] = [];
    for (const key of Object.keys(formatThemeRegistry.formats)) {
      const over = (user: typeof modernTheme) =>
        resolveTheme(user, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, registry).colors;
      const [dark, light] = [over(modernTheme), over(modernLightTheme)];
      for (const [fg, bg] of [['text', 'bg'], ['text', 'bgSecondary'], ['cellNote', 'trackerRowEven'], ['cellEffect', 'trackerRowEven']] as const) {
        const [d, l] = [contrastRatio(dark[fg]!, dark[bg]!), contrastRatio(light[fg]!, light[bg]!)];
        if (l < 3 && l < d) worse.push(`${key} ${fg}/${bg} ${d.toFixed(1)} -> ${l.toFixed(1)}`);
      }
    }
    expect(worse).toEqual([]);
  });
});
