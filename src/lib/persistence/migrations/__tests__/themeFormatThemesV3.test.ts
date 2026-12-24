import { describe, expect, it } from 'vitest';
import { migrateThemeStore, THEME_STORE_VERSION } from '../themeFormatThemesV2';

/** What version 6 adds to a save without a loaded format. */
const v6 = { keepFormatTheme: false, songFormatKeys: null };

describe('theme store v2 to v3 migration', () => {
  it('drops per-format overrides and keeps format themes on', () => {
    const out = migrateThemeStore({ currentThemeId: 'modern', formatThemesEnabled: true, formatThemeOverrides: ['mod'] }, 2) as Record<string, unknown>;
    expect(out.formatThemesEnabled).toBe(true);
    expect('formatThemeOverrides' in out).toBe(false);
  });
  it('keeps an explicit off from v2', () => {
    expect((migrateThemeStore({ formatThemesEnabled: false }, 2) as Record<string, unknown>).formatThemesEnabled).toBe(false);
  });
  it('drops the PT2.3 look setting from v3', () => {
    const out = migrateThemeStore({ formatThemesEnabled: false, pt23LookEnabled: true }, 3) as Record<string, unknown>;
    expect(out).toEqual({ formatThemesEnabled: false, ...v6 });
  });
  it('turns Modern in light mode into the Modern Light theme and drops the mode', () => {
    const light = { currentThemeId: 'modern', previousThemeId: 'modern', themeMode: 'light', formatThemesEnabled: true };
    expect(migrateThemeStore(light, 4)).toEqual({ currentThemeId: 'modern-light', previousThemeId: 'modern-light', formatThemesEnabled: true, ...v6 });
    expect(migrateThemeStore({ ...light, themeMode: 'dark' }, 4)).toEqual({ currentThemeId: 'modern', previousThemeId: 'modern', formatThemesEnabled: true, ...v6 });
    expect(migrateThemeStore({ currentThemeId: 'custom', themeMode: 'light' }, 4)).toEqual({ currentThemeId: 'custom', ...v6 });
  });
  it('leaves current-version state alone', () => {
    const state = { formatThemesEnabled: false };
    expect(migrateThemeStore(state, THEME_STORE_VERSION)).toBe(state);
  });
});
