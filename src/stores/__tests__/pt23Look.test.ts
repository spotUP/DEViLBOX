import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme } from '../formatTheme';
import { themes } from '../useThemeStore';

describe('pt23LookRegistry', () => {
  it('applies with no setting: a ProTracker song resolves to the layout card', () => {
    expect(pt23LookRegistry()).not.toBe(formatThemeRegistry);
    expect(Object.values(pt23LookRegistry().formats).some((f) => f.platform === 'protracker-2-3-devilbox-layout')).toBe(true);
  });

  // The look needs the generated `chrome` block of the platform; without it the registry stays untouched.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['protracker-2-3'] ?? {})))('adds the bevel treatment and one flat panel colour for a ProTracker song only', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const on = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, pt23LookRegistry());
    const mod = on(['mod']);
    expect(mod.layers?.treatments).toContain('panelBevel');
    expect(mod.colors.bg).toBe(mod.colors.bgSecondary);
    expect(on(['xm']).layers?.treatments ?? []).not.toContain('panelBevel');
    // The switch "Use default theme everywhere" turns the look off with the rest.
    expect(resolveTheme(modern, modern, { formatThemesEnabled: false, activeFormatKeys: ['mod'] }, pt23LookRegistry())).toBe(modern);
  });

  // Owner 2026-12-08: SoundTracker Pro II is a ProTracker derivative: same layout, its own measured colours.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['soundtracker-pro-ii'] ?? {})))('gives SoundTracker Pro II the layout in its own colours', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const look = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, pt23LookRegistry());
    const stp = look(['stp']);
    const panel = formatThemeRegistry.platforms['soundtracker-pro-ii'].chrome?.panel;
    expect(stp.layers?.treatments).toContain('panelBevel');
    expect(stp.layers?.font?.family).toMatch(/^'PT2'/);
    expect(stp.colors.bg).toBe(panel);
    expect(stp.layers?.cssVars?.['--ft-font-px']).toBe('8px'); // PT2 cell, not the Topaz card's
    expect(stp.colors.bg).not.toBe(look(['mod']).colors.bg);
    expect(stp.colors.textInverse).not.toBe(stp.colors.accent); // text on an accent fill stays readable
  });

  // Owner 2026-12-20: "use the protracker ui just change the colors" (four rejected button styles before it).
  it('gives Syntracker the ProTracker interface in blue, with no button face darker than its panel', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const look = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, pt23LookRegistry());
    const [syn, mod] = [look(['uade_synmod']), look(['mod'])];
    expect(syn.layers?.treatments).toEqual(mod.layers?.treatments);
    expect(syn.layers?.font).toEqual(mod.layers?.font);
    // The selected list line (--ft-row-sel) is worked out per palette and is absent where the bar would be lost in the list.
    const cardVars = (t: typeof syn) => Object.keys(t.layers?.cssVars ?? {}).filter((k) => !k.startsWith('--ft-row-sel')).sort();
    expect(cardVars(syn)).toEqual(cardVars(mod)); // no card button or label colours left over
    const light = (hex: string) => Math.max(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
    const c = syn.colors;
    for (const face of [c.bg, c.bgTertiary, c.bgHover, c.bgActive]) expect(light(face)).toBeGreaterThanOrEqual(light(c.bgSecondary));
    expect(light(c.borderLight)).toBeGreaterThan(light(c.bgSecondary)); // raised: light edge above the face, dark edge below
    expect(c.border < c.bgSecondary).toBe(true);
    expect(c.trackerRowEven).toBe('#000044'); // the pattern keeps the editor's navy
    expect(c.bgSecondary).not.toBe(mod.colors.bgSecondary);
  });

  // Owner 2026-12-07: 16 px text is a redrawn face, not PT2 with every pixel doubled.
  it('names a redrawn face for 2x text, shipped and used by the large-text rule', () => {
    const modern = themes.find(t => t.id === 'modern') ?? themes[0];
    const font = resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry()).layers?.font;
    expect(font?.big?.family).toMatch(/^'PT2Big'/);
    expect(existsSync(`public${font?.big?.url}`)).toBe(true);
    expect(readFileSync('src/styles/pt23-components.css', 'utf8')).toMatch(/--ft-font-large:\s*'PT2Big'/);
    expect(readFileSync('src/index.css', 'utf8')).toContain('font-family: var(--ft-font-large, var(--theme-font-mono)) !important;');
    // Owner 2026-12-08: only a redrawn face is drawn 2x; other bitmap looks keep large text 1:1 at their cell.
    expect(readFileSync('src/styles/pt23-components.css', 'utf8')).toMatch(/--ft-font-large-scale:\s*2/);
    expect(readFileSync('src/index.css', 'utf8')).toContain('font-size: calc(var(--ft-font-large-scale, 1) * var(--ft-font-px, 8px)) !important;');
  });

  // Owner 2026-12-07: "pt never use white text". Headlines, captions and values are dark; labels light grey.
  it.skipIf(!('chrome' in (formatThemeRegistry.platforms['protracker-2-3'] ?? {})))('has dark primary text, dark readable labels and no near-white text role', () => {
    const modern = themes.find((t) => t.id === 'modern')!;
    const c = resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: ['mod'] }, pt23LookRegistry()).colors;
    const luminance = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    expect(c.text).toBe('#000000');
    // Owner 2026-12-10: "fix color contrast issues in all themes". Light grey (#bbbbbb) labels are 1.9:1 on the
    // #888888 panel; the contrast pass (themeContrast.ts) darkens them to 4.5:1 and 3:1, never toward white.
    expect(c.textSecondary).toBe('#1e1e1e');
    // Format looks hold muted text to 4.5:1 on their panel as well (formatTheme.ts mutedReads, owner 2026-12-17).
    expect(c.textMuted).toBe('#1f1f1f');
    for (const role of [c.text, c.textSecondary, c.textMuted, c.textInverse, c.accent, c.accentSecondary, c.accentHighlight, c.error, c.success, c.warning]) {
      expect(luminance(role), role).toBeLessThan(0.85);
    }
  });
});
