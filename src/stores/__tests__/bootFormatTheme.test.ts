import { describe, it, expect, vi } from 'vitest';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { modernTheme } from '../useThemeStore';

// BOOT-THEME-FLASH (owner 2026-12-10): the restored song's format theme is on the page
// before React mounts, from the theme store's persisted format keys.
describe('Boot applies the persisted format theme before first paint', () => {
  it('rehydration keeps the format keys and sets the format colours on <html>', async () => {
    const key = Object.keys(formatThemeRegistry.formats).find((k) =>
      resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [k] }).colors.bg !== modernTheme.colors.bg)!;
    expect(key).toBeDefined();
    localStorage.setItem('devilbox-theme', JSON.stringify({
      state: { currentThemeId: 'modern', formatThemesEnabled: true, activeFormatKeys: [key] },
      version: 4,
    }));
    vi.resetModules();
    const { useThemeStore } = await import('../useThemeStore');
    expect(useThemeStore.getState().activeFormatKeys).toEqual([key]);
    const bg = useThemeStore.getState().getCurrentTheme().colors.bg;
    expect(document.documentElement.style.getPropertyValue('--color-bg')).toBe(bg);
    expect(bg).not.toBe(modernTheme.colors.bg);
  });
});
