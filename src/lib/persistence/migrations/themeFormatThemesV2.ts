/**
 * Theme store migrations to v3 (THEME-UX-SIMPLE, owner 2026-12-09).
 *
 * v2 turned per-format editor themes on (v1 persisted `formatThemesEnabled:
 * false` as a plain default, not a user choice). v3 drops the per-format
 * "keep my theme" list: the one Settings switch "Use default theme everywhere"
 * (the inverse of `formatThemesEnabled`) replaces it. Users who had overrides
 * get format themes on for every format; the per-format choice is not kept.
 *
 * v4 drops the `pt23LookEnabled` setting: the ProTracker 2.3 look always applies
 * while format themes are on.
 *
 * v5 drops the Settings "Theme mode" (owner 2026-12-21): Modern Dark and Modern
 * Light are themes of their own. Modern in light mode becomes Modern Light;
 * every other theme shows as designed.
 *
 * v6 adds the switch "Keep format theme" (off) and the loaded song's own format
 * beside the shown one; until now the two were the same.
 */
import { migrateThemeStoreV1 } from './themeHardcoreV1';

export const THEME_STORE_VERSION = 6;
export const MODERN_LIGHT_THEME_ID = 'modern-light';

/** zustand persist `migrate`: returns the stored state at THEME_STORE_VERSION. */
export function migrateThemeStore(persisted: unknown, version: number): unknown {
  const v1 = migrateThemeStoreV1(persisted, version);
  if (version >= THEME_STORE_VERSION || !v1 || typeof v1 !== 'object') return v1;
  const { formatThemeOverrides: _dropped, pt23LookEnabled: _pt23, themeMode, ...rest } = v1 as Record<string, unknown>;
  if (themeMode === 'light') {
    for (const key of ['currentThemeId', 'previousThemeId']) if (rest[key] === 'modern') rest[key] = MODERN_LIGHT_THEME_ID;
  }
  if (version < 3) rest.formatThemesEnabled = version < 2 ? true : rest.formatThemesEnabled !== false;
  return { ...rest, keepFormatTheme: false, songFormatKeys: rest.activeFormatKeys ?? null };
}
