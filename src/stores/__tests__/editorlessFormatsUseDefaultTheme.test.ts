import { describe, it, expect } from 'vitest';
import { resolveTheme, formatThemeRegistry, fileThemeKeys, activeFormatThemeKey } from '../formatTheme';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { modernTheme, type Theme } from '../useThemeStore';

// Owner 2026-12-09: Medley Sound, Dynamic Synthesizer, Synth Pack and Beathoven Synthesizer have no original pattern editor of their own
// (text UI or none), so DEViLBOX has no look for them; their songs show the user's own (default) theme.
const user: Theme = { id: 'user', name: 'User', colors: { ...modernTheme.colors } };

const KEYS = ['medley', 'uade_mso', 'dynamicSynthesizer', 'dynamicsynthesizer', 'synthPack', 'synthpack', 'uade_osp', 'beathoven', 'uade_bss'];
const FILES = ['combat.mso', 'dns.ptc', 'smp.ptc', 'centerbase_soft.osp', 'centerbase soft.osp', 'smp.set', 'beathoven_smallest.bss'];

describe('Formats without their own editor use the default theme', () => {
  it.each(KEYS)('%s claims no format theme', (key) => {
    expect(formatThemeRegistry.formats[key]).toBeUndefined();
    expect(resolveTheme(user, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] })).toBe(user);
  });

  it.each(FILES)('keys of a loaded %s file resolve to no format theme', (name) => {
    const keys = fileThemeKeys(detectFormat(name)?.key, name, false);
    expect(activeFormatThemeKey(keys, formatThemeRegistry)).toBeUndefined();
    expect(resolveTheme(user, modernTheme, { formatThemesEnabled: true, activeFormatKeys: keys })).toBe(user);
  });
});
