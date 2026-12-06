import { beforeEach, describe, expect, it } from 'vitest';
import { migrateThemeStoreV1, THEME_STORE_VERSION } from '../themeHardcoreV1';
import { hardcoreThemes, themes, useThemeStore } from '@stores/useThemeStore';

describe('theme store v0 to v1 migration', () => {
  it('adds hardcore fields with the stored theme as the theme to restore', () => {
    const out = migrateThemeStoreV1({ currentThemeId: 'custom', customThemeColors: null }, 0);
    expect(out).toEqual({
      currentThemeId: 'custom',
      customThemeColors: null,
      hardcoreMode: false,
      hardcoreSkinId: 'hardcore-wb13',
      previousThemeId: 'custom',
    });
  });

  it('falls back to modern when v0 data has no theme id', () => {
    const out = migrateThemeStoreV1({}, 0) as { previousThemeId: string; hardcoreMode: boolean };
    expect(out.previousThemeId).toBe('modern');
    expect(out.hardcoreMode).toBe(false);
  });

  it('leaves current-version data untouched', () => {
    const state = { currentThemeId: 'hardcore-wb13', hardcoreMode: true };
    expect(migrateThemeStoreV1(state, THEME_STORE_VERSION)).toBe(state);
  });
});

describe('hardcore mode toggle', () => {
  beforeEach(() => {
    useThemeStore.getState().setTheme('modern');
  });

  it('keeps hardcore skins out of the normal theme list', () => {
    expect(hardcoreThemes.map((t) => t.id)).toContain('hardcore-wb13');
    expect(themes.some((t) => t.id.startsWith('hardcore-'))).toBe(false);
  });

  it('switches to the skin and back to the previous theme', () => {
    useThemeStore.getState().setTheme('custom');
    useThemeStore.getState().setHardcoreMode(true);
    let s = useThemeStore.getState();
    expect(s.hardcoreMode).toBe(true);
    expect(s.currentThemeId).toBe('hardcore-wb13');
    expect(document.documentElement.getAttribute('data-theme')).toBe('hardcore-wb13');

    useThemeStore.getState().setHardcoreMode(false);
    s = useThemeStore.getState();
    expect(s.hardcoreMode).toBe(false);
    expect(s.currentThemeId).toBe('custom');
    expect(document.documentElement.getAttribute('data-theme')).toBe('custom');
  });

  it('remembers the skin choice while off and applies it when on', () => {
    useThemeStore.getState().setHardcoreSkin('hardcore-wb13');
    expect(useThemeStore.getState().currentThemeId).toBe('modern');
    useThemeStore.getState().setHardcoreMode(true);
    expect(useThemeStore.getState().currentThemeId).toBe('hardcore-wb13');
    useThemeStore.getState().setHardcoreMode(false);
    expect(useThemeStore.getState().currentThemeId).toBe('modern');
  });
});
