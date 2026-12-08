import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme } from '../formatTheme';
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

  // Owner 2026-12-08: SoundTracker Pro II is a ProTracker derivative: same layout, its own measured colours.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['soundtracker-pro-ii'] ?? {})))('gives SoundTracker Pro II the layout in its own colours', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const look = (keys: string[], enabled: boolean) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, pt23LookRegistry(enabled));
    const stp = look(['stp'], true);
    const panel = formatThemeRegistry.platforms['soundtracker-pro-ii'].chrome?.panel;
    expect(stp.layers?.treatments).toContain('panelBevel');
    expect(stp.layers?.font?.family).toMatch(/^'PT2'/);
    expect(stp.colors.bg).toBe(panel);
    expect(stp.layers?.cssVars?.['--ft-font-px']).toBe('8px'); // PT2 cell, not the Topaz card's
    expect(stp.colors.bg).not.toBe(look(['mod'], true).colors.bg);
    expect(stp.colors.textInverse).not.toBe(stp.colors.accent); // text on an accent fill stays readable
    expect(look(['stp'], false).layers?.treatments ?? []).not.toContain('panelBevel');
  });

  // Owner 2026-12-07: 16 px text is a redrawn face, not PT2 with every pixel doubled.
  it('names a redrawn face for 2x text, shipped and used by the large-text rule', () => {
    const modern = themes.find(t => t.id === 'modern') ?? themes[0];
    const font = resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry(true)).layers?.font;
    expect(font?.big?.family).toMatch(/^'PT2Big'/);
    expect(existsSync(`public${font?.big?.url}`)).toBe(true);
    expect(readFileSync('src/styles/pt23-components.css', 'utf8')).toMatch(/--ft-font-large:\s*'PT2Big'/);
    expect(readFileSync('src/index.css', 'utf8')).toContain('font-family: var(--ft-font-large, var(--theme-font-mono)) !important;');
    // Owner 2026-12-08: only a redrawn face is drawn 2x; other bitmap looks keep large text 1:1 at their cell.
    expect(readFileSync('src/styles/pt23-components.css', 'utf8')).toMatch(/--ft-font-large-scale:\s*2/);
    expect(readFileSync('src/index.css', 'utf8')).toContain('font-size: calc(var(--ft-font-large-scale, 1) * var(--ft-font-px, 8px)) !important;');
  });

  // Owner 2026-12-07: "pt never use white text". Headlines, captions and values are dark; labels light grey.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['protracker-2-3'] ?? {})))('has dark primary text, light grey labels and no near-white text role', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const c = resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry(true)).colors;
    const luminance = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    expect(c.text).toBe('#000000');
    expect(c.textSecondary).toBe('#bbbbbb');
    expect(c.textMuted).toBe('#bbbbbb');
    for (const role of [c.text, c.textSecondary, c.textMuted, c.textInverse, c.accent, c.accentSecondary, c.accentHighlight, c.error, c.success, c.warning]) {
      expect(luminance(role), role).toBeLessThan(0.85);
    }
  });
});
