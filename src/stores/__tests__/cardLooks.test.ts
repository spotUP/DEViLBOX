import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FORMAT_THEME_PALETTES } from '@/generated/formatThemePalettes';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { themes } from '../useThemeStore';

const modern = themes.find((t) => t.id === 'modern')!;
const resolve = (keys: string[]) =>
  resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, formatThemeRegistry);

describe('card looks', () => {
  it('gives a platform card its colours, font and no device case', () => {
    const theme = resolve(['nsf']);
    expect(theme.colors.bg).toBe('#e9e1cb');
    expect(theme.layers?.device).toBeUndefined();
    expect(theme.layers?.treatments).toEqual(['pixelFont']);
    expect(theme.layers?.font?.url).toBe('/fonts/pressstart2p.ttf');
    expect(theme.layers?.cssVars?.['--ft-font-px']).toBe('8px');
  });

  it('lays the editor structure over the generated palette', () => {
    const theme = resolve(['xm']);
    expect(theme.layers?.treatments).toEqual(['buttonFace', 'bevel', 'labelText']);
    expect(theme.layers?.cssVars).toMatchObject({ '--ft-btn-bg': '#828286', '--ft-bevel-light': '#cbcbd3', '--ft-scope-trace': '#7d92aa' });
    expect(formatThemeRegistry.platforms['fasttracker-2'].roles).toEqual(FORMAT_THEME_PALETTES.platforms['fasttracker-2'].roles);
  });

  it('uses a 16 px cell and one letter case where the machine has them', () => {
    expect(resolve(['it']).layers?.cssVars?.['--ft-font-px']).toBe('16px');
    expect(resolve(['c64sid']).layers?.cssVars?.['--ft-case']).toBe('uppercase');
  });

  it('leaves the ProTracker palette alone and ships every font it names', () => {
    expect(formatThemeRegistry.platforms['protracker-2-3']).toBe(FORMAT_THEME_PALETTES.platforms['protracker-2-3']);
    for (const p of Object.values(formatThemeRegistry.platforms)) {
      const url = p.layers?.font?.url;
      if (url) expect(existsSync(`public${url}`), url).toBe(true);
    }
  });
});
