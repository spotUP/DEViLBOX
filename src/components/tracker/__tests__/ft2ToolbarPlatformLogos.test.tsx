/**
 * The platform logos of a format look render in the FT2 toolbar (right side, panel height),
 * not in the top bar. A look with no system logo shows the animated Up Rough logo there (owner 2026-12-20).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { render, cleanup, waitFor } from '@testing-library/react';
import { useThemeStore, themes, hardcoreThemes, type Theme } from '@stores/useThemeStore';
import { upRoughLogoInner } from '@components/visualization/upRoughLogoSvg';
import { formatThemeRegistry, systemLogosOf } from '@stores/formatTheme';
import { PlatformLogos } from '../FT2Toolbar/PlatformLogos';
import { CARD_LOGOS } from '@generated/formatThemePalettes';

const logosFor = (state: Partial<ReturnType<typeof useThemeStore.getState>>): string[] => {
  useThemeStore.setState({ currentThemeId: 'modern', formatThemesEnabled: true, defaultThemeOnly: false, ...state });
  const { container } = render(<PlatformLogos rows={2} />);
  return [...container.querySelectorAll('.ft2-logos img')].map((img) => img.getAttribute('src') ?? '');
};

describe('FT2 toolbar platform logos', () => {
  afterEach(cleanup);

  it('shows the logos of the loaded format look', () => {
    expect(logosFor({ activeFormatKeys: ['mod'] })).toEqual([
      '/images/platform-logos/commodore-amiga.svg',
      '/images/platform-logos/amiga-checkmark.svg',
    ]);
    cleanup();
    expect(logosFor({ activeFormatKeys: ['nsf'] })).toEqual(['/images/platform-logos/famicom.svg']);
  });

  it('shows the Up Rough logo where the look has no system logo (default look, format looks off)', async () => {
    // The shared file itself, served from disk.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(readFileSync('public/assets/up-rough-logo.svg', 'utf-8'))));
    for (const state of [{ activeFormatKeys: null }, { activeFormatKeys: ['mod'], formatThemesEnabled: false }]) {
      expect(logosFor(state)).toEqual([]);
      const logo = document.querySelector('.ft2-logos [role="img"]')!;
      expect(logo.getAttribute('aria-label')).toBe('Up Rough');
      expect(logo.getAttribute('class')).toMatch(/\btext-text-primary\b/); // theme text colour: reads on light and dark
      // Sized by its view box before the file arrives: cropped to the complete logo, wider than tall.
      expect(logo.getAttribute('viewBox')).toBe('46 174 546 129');
      await waitFor(() => expect(logo.querySelector('style')).not.toBeNull()); // the file arrived
      expect(document.getElementById('Comp-1')).toBeNull();
      cleanup();
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.ft2-logos [data-devilbox-logo]')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('inlines the shared Up Rough file in the theme colour, with names of its own', () => {
    const file = readFileSync('public/assets/up-rough-logo.svg', 'utf-8');
    const inner = upRoughLogoInner(file, 'toolbar');
    expect(inner.match(/<path/g)?.length).toBe(14);
    expect(inner).toContain('currentColor');
    expect(inner).not.toContain('#fff');
    // No name shared with the visualizer's copy of the same file.
    expect(inner).not.toMatch(/\ba\d+_/);
    expect(inner).toContain('@keyframes toolbar1_do');
    expect(inner).not.toContain('Comp-1');
    expect(inner).not.toMatch(/<\/?svg/);
  });

  it('resolves every registered theme and look to a logo: its own system logos or the Up Rough logo', () => {
    // The registry itself: user themes, hardcore skins and every format look.
    const registered: Record<string, Pick<Theme, 'layers'>> = {
      ...Object.fromEntries([...themes, ...hardcoreThemes].map((t) => [`theme:${t.id}`, t])),
      ...Object.fromEntries(Object.entries(formatThemeRegistry.platforms).map(([slug, p]) => [`look:${slug}`, { layers: p.layers }])),
    };
    const upRough: string[] = [];
    for (const [id, theme] of Object.entries(registered)) {
      const own = systemLogosOf(theme);
      if (own) expect(own.filter((file) => !existsSync(`public/images/platform-logos/${file}`)), id).toEqual([]);
      else upRough.push(id);
    }
    expect(upRough).toContain('theme:modern');
    expect(Object.keys(registered).length).toBeGreaterThan(upRough.length); // looks with a system logo keep it
    if (process.env.LOGO_LIST_OUT) writeFileSync(process.env.LOGO_LIST_OUT, upRough.join('\n'));
  });

  it('keeps the logos off the panel edges', () => {
    useThemeStore.setState({ currentThemeId: 'modern', formatThemesEnabled: true, defaultThemeOnly: false, activeFormatKeys: ['mod'] });
    const { container } = render(<PlatformLogos rows={2} />);
    expect(container.querySelector('.ft2-logos > div')?.className).toMatch(/\bp-2\b/);
    // One inset on every side: the cell already reaches over the toolbar's right padding (index.css).
    expect(container.querySelector('.ft2-logos > div')?.className).not.toMatch(/\bpr-/);
    expect(readFileSync('src/index.css', 'utf-8')).toMatch(/\.ft2-toolbar > \.ft2-logos \{[^}]*margin-right: calc\(-1 \* var\(--ft2-toolbar-pad-x\)\)/);
    // Shrunk img boxes are wider than the glyph; object-right keeps the ink on the right edge.
    expect(container.querySelector('.ft2-logos img')?.className).toMatch(/\bobject-right\b/);
  });

  it('ships a file for every card logo', () => {
    const files = new Set(Object.values(CARD_LOGOS).flat());
    expect([...files].filter((file) => !existsSync(`public/images/platform-logos/${file}`))).toEqual([]);
  });

  it('is rendered by the FT2 toolbar and no longer by the top bar', () => {
    expect(readFileSync('src/components/tracker/FT2Toolbar/FT2Toolbar.tsx', 'utf-8')).toContain('<PlatformLogos');
    expect(readFileSync('src/components/layout/NavBar.tsx', 'utf-8')).not.toMatch(/platform-logos|PlatformLogos/);
  });
});
