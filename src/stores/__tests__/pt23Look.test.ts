import { describe, expect, it } from 'vitest';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { pt23LookRegistry } from '../pt23Look';
import { themes } from '../useThemeStore';

describe('pt23LookRegistry', () => {
  it('returns the generated registry untouched when the flag is off', () => {
    expect(pt23LookRegistry(false)).toBe(formatThemeRegistry);
    expect(pt23LookRegistry(undefined)).toBe(formatThemeRegistry);
  });

  // The look needs the generated `chrome` block of the platform; without it the registry stays untouched.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['protracker-2-3'] ?? {})))('adds the bevel treatment and one flat panel colour for a ProTracker song only', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const on = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, pt23LookRegistry(true));
    const mod = on(['mod']);
    expect(mod.layers?.treatments).toContain('panelBevel');
    expect(mod.colors.bg).toBe(mod.colors.bgSecondary);
    expect(on(['xm']).layers?.treatments ?? []).not.toContain('panelBevel');
    // "Keep my theme" for mod: the look still applies; with the look off the user theme stays.
    const keep = { formatThemesEnabled: true, activeFormatKeys: ['mod'], formatThemeOverrides: ['mod'] };
    expect(resolveTheme(modern, modern, keep, pt23LookRegistry(true)).layers?.treatments).toContain('panelBevel');
    expect(resolveTheme(modern, modern, keep, pt23LookRegistry(false))).toBe(modern);
  });
});
