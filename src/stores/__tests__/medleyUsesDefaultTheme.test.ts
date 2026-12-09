import { describe, it, expect } from 'vitest';
import { resolveTheme, formatThemeRegistry, fileThemeKeys, activeFormatThemeKey } from '../formatTheme';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { modernTheme, type Theme } from '../useThemeStore';

// Owner 2026-12-09: the original Medley Sound editor on the Amiga is a text UI, so DEViLBOX has no Medley look;
// a Medley song shows the user's own (default) theme.
const user: Theme = { id: 'user', name: 'User', colors: { ...modernTheme.colors } };

describe('Medley uses the default theme', () => {
  it.each(['medley', 'uade_mso'])('%s claims no format theme', (key) => {
    expect(formatThemeRegistry.formats[key]).toBeUndefined();
    expect(resolveTheme(user, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] })).toBe(user);
  });

  it.each(['combat.mso'])('keys of a loaded %s file resolve to no format theme', (name) => {
    const keys = fileThemeKeys(detectFormat(name)?.key, name, false);
    expect(activeFormatThemeKey(keys, formatThemeRegistry)).toBeUndefined();
    expect(resolveTheme(user, modernTheme, { formatThemesEnabled: true, activeFormatKeys: keys })).toBe(user);
  });
});
