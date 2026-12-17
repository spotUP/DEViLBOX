/**
 * The platform logos of a format look render in the FT2 toolbar (right side, panel height),
 * not in the top bar, and not at all in the default look (owner 2026-12-17).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { render, cleanup } from '@testing-library/react';
import { useThemeStore } from '@stores/useThemeStore';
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

  it('shows nothing in the default look', () => {
    expect(logosFor({ activeFormatKeys: null })).toEqual([]);
    cleanup();
    expect(logosFor({ activeFormatKeys: ['mod'], formatThemesEnabled: false })).toEqual([]);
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
