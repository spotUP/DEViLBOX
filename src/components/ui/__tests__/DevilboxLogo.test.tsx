/**
 * The DEViLBOX logo is pixel art while a retro look is active and vector otherwise (owner
 * 2026-12-20). The retro rule is isRetroLook in formatTheme.ts, from the theme data.
 */
import type React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { useThemeStore, themes, hardcoreThemes } from '@stores/useThemeStore';
import { formatThemeRegistry, isRetroLook } from '@stores/formatTheme';
import { DevilboxLogo } from '../DevilboxLogo';

const logoUnder = (state: Partial<ReturnType<typeof useThemeStore.getState>>, props: React.ComponentProps<typeof DevilboxLogo> = {}): Element => {
  useThemeStore.setState({ currentThemeId: 'modern', formatThemesEnabled: true, defaultThemeOnly: false, activeFormatKeys: null, ...state });
  return render(<DevilboxLogo {...props} />).container.querySelector('[data-devilbox-logo]')!;
};

describe('DEViLBOX logo, pixel-art version', () => {
  afterEach(() => {
    cleanup();
    useThemeStore.setState({ currentThemeId: 'modern', activeFormatKeys: null });
  });

  it('calls a look retro by its pixel font treatment, and the hardcore skins retro too', () => {
    const { platforms } = formatThemeRegistry;
    expect(isRetroLook(platforms.famitracker)).toBe(true);
    expect(isRetroLook(platforms['tfm-music-maker'])).toBe(false);
    for (const theme of themes) expect(isRetroLook(theme)).toBe(false);
    for (const theme of hardcoreThemes) expect(isRetroLook(theme)).toBe(true);
  });

  it('draws vector in a modern theme and pixel art in a retro look', () => {
    expect(logoUnder({}).hasAttribute('data-pixel')).toBe(false);
    cleanup();
    const famitracker = Object.keys(formatThemeRegistry.formats).find((key) => formatThemeRegistry.formats[key].platform === 'famitracker')!;
    const logo = logoUnder({ activeFormatKeys: [famitracker] });
    expect(logo.hasAttribute('data-pixel')).toBe(true);
    expect(logo.getAttribute('aria-label')).toBe('DEViLBOX');
    expect(logo.getAttribute('shape-rendering')).toBe('crispEdges');
  });

  it('scales the pixel grid by whole numbers only', () => {
    // The mark is 12 x 16 cells: 36 px asked gives 2 x (32 px), never 2.25 x.
    expect((logoUnder({}, { pixel: true, size: 36 }) as SVGElement).style.height).toBe('32px');
    cleanup();
    expect((logoUnder({}, { pixel: true, size: 10 }) as SVGElement).style.height).toBe('16px');
    cleanup();
    // The prop wins over the theme, both ways.
    expect(logoUnder({}, { pixel: false }).hasAttribute('data-pixel')).toBe(false);
  });

  it('draws the animated parts (cube, horns, two eyelids) in every drawing, vector and pixel', () => {
    for (const props of [{ drawing: 16 }, { drawing: 32 }, { drawing: 512 }, { pixel: true }] as const) {
      const logo = logoUnder({}, { ...props, variant: 'horizontal' });
      expect(logo.classList.contains('dvb-logo')).toBe(true);
      expect(logo.querySelectorAll('.dvb-cube .dvb-horns path').length).toBeGreaterThanOrEqual(2);
      const lids = logo.querySelectorAll('.dvb-cube .dvb-lid');
      expect(lids.length).toBe(2);
      for (const lid of lids) expect(lid.getAttribute('d')).toMatch(/^M\d/);
      cleanup();
    }
  });
});
