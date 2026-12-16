import { describe, it, expect } from 'vitest';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { modernTheme, useThemeStore } from '../useThemeStore';

// MODERN-THEME-FONT (owner 2026-12-17): Modern draws font-mono chrome labels in Inter;
// code/hex text (--theme-font-code) and every format look stay monospace.
describe('Modern theme label font', () => {
  const css = (name: string) => document.documentElement.style.getPropertyValue(name);

  it('Modern sets proportional labels and keeps a monospace code face', () => {
    const s = useThemeStore.getState();
    s.setActiveFormat(null);
    s.setTheme('modern');
    expect(css('--theme-font-mono')).toContain('Inter');
    expect(css('--theme-font-code')).toContain('JetBrains Mono');
  });

  it('a format look over Modern keeps monospace labels', () => {
    const key = Object.keys(formatThemeRegistry.formats).find((k) =>
      resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [k] }) !== modernTheme)!;
    const s = useThemeStore.getState();
    s.setTheme('modern');
    s.setFormatThemesEnabled(true);
    s.setActiveFormat([key]);
    expect(css('--theme-font-mono')).toBe(css('--theme-font-code'));
    s.setActiveFormat(null);
  });
});
