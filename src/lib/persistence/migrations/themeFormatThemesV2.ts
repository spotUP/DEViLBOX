/**
 * Theme store v1 to v2 (FORMAT-THEMES-APP, owner 2026-12-07 "Lift for all").
 *
 * v2 turns per-format editor themes on. v1 persisted `formatThemesEnabled:
 * false` as a plain default (the flag had no UI), so the stored value is not a
 * user choice and migrates to true. Per-format "keep my theme" overrides stay.
 */
import { migrateThemeStoreV1 } from './themeHardcoreV1';

export const THEME_STORE_VERSION = 2;

/** zustand persist `migrate`: returns the stored state at THEME_STORE_VERSION. */
export function migrateThemeStore(persisted: unknown, version: number): unknown {
  const v1 = migrateThemeStoreV1(persisted, version);
  if (version >= THEME_STORE_VERSION || !v1 || typeof v1 !== 'object') return v1;
  return { ...v1, formatThemesEnabled: true };
}
