/**
 * Theme store v0 to v1 (AMIGA-HARDCORE phase 1).
 *
 * v1 adds hardcore mode: the toggle itself, the chosen skin, and the theme to
 * return to when hardcore mode is switched off. v0 data had no hardcore mode,
 * so it migrates to "off", the default skin, and the stored theme as the
 * theme to restore. The persisted key `devilbox-theme` stays; the zustand
 * persist version is the schema version.
 */
export const THEME_STORE_VERSION = 1;
export const HARDCORE_PREFIX = 'hardcore-';
export const DEFAULT_HARDCORE_SKIN = 'hardcore-wb13';

export interface ThemeStoreV1Fields {
  currentThemeId: string;
  hardcoreMode: boolean;
  hardcoreSkinId: string;
  previousThemeId: string;
}

export function isHardcoreThemeId(id: string | undefined | null): boolean {
  return typeof id === 'string' && id.startsWith(HARDCORE_PREFIX);
}

/** zustand persist `migrate`: returns the stored state at THEME_STORE_VERSION. */
export function migrateThemeStoreV1(persisted: unknown, version: number): unknown {
  if (version >= THEME_STORE_VERSION || !persisted || typeof persisted !== 'object') return persisted;
  const state = persisted as Record<string, unknown>;
  const current = typeof state.currentThemeId === 'string' ? state.currentThemeId : 'modern';
  const previous = isHardcoreThemeId(current) ? 'modern' : current;
  return {
    ...state,
    currentThemeId: previous,
    hardcoreMode: false,
    hardcoreSkinId: DEFAULT_HARDCORE_SKIN,
    previousThemeId: previous,
  };
}
