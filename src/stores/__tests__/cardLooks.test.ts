import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_LOGOS, FORMAT_THEME_PALETTES } from '@/generated/formatThemePalettes';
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

  it('gives the four console cards their hardware case details and button colours', () => {
    for (const slug of ['mega-drive', 'neo-geo', 'zx-spectrum', 'atari-2600']) {
      const layers = formatThemeRegistry.platforms[slug].layers;
      expect(layers?.treatments, slug).toEqual(expect.arrayContaining(['pixelFont', 'buttonFace', 'bevel', 'caseTrim']));
      expect(layers?.cssVars?.['--ft-case-top'], slug).toBeTruthy();
      expect(layers?.cssVars?.['--ft-screen-frame'], slug).toBeTruthy();
      expect(layers?.logos?.length, slug).toBeGreaterThan(0);
    }
    expect(resolve(['gym']).layers?.treatments).toContain('caseTrim');
    expect(resolve(['ay']).layers?.cssVars?.['--ft-screen-frame']).toContain('#d70000');
    expect(resolve(['gbs']).layers?.treatments).not.toContain('caseTrim');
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
    // Only the card's logos are laid over it; colours stay the generated objects.
    const pt = formatThemeRegistry.platforms['protracker-2-3'];
    const generated = FORMAT_THEME_PALETTES.platforms['protracker-2-3'];
    expect(pt.roles).toBe(generated.roles);
    expect(pt.chrome).toBe(generated.chrome);
    expect(pt.colors).toBe(generated.colors);
    expect(pt.layers).toEqual({ ...generated.layers, logos: ['commodore-amiga.svg', 'amiga-checkmark.svg'] });
    for (const p of Object.values(formatThemeRegistry.platforms)) {
      const url = p.layers?.font?.url;
      if (url) expect(existsSync(`public${url}`), url).toBe(true);
    }
  });

  it('gives console, device and Amiga looks the logos of their design cards, all served', () => {
    expect(resolve(['nsf']).layers?.logos).toEqual(['famicom.svg']);
    expect(resolve(['gbs']).layers?.logos).toEqual(['game-boy.svg']);
    expect(resolve(['gbs']).layers?.device).toBe('dmg');
    expect(resolve(['okt']).layers?.logos).toEqual(['commodore-amiga.svg', 'amiga-checkmark.svg']);
    // Every look a card with a logo maps to carries it, and the file is in public/.
    for (const [slug, logos] of Object.entries(CARD_LOGOS)) {
      for (const logo of logos) expect(existsSync(`public/images/platform-logos/${logo}`), logo).toBe(true);
      const look = formatThemeRegistry.platforms[slug];
      if (look) expect(look.layers?.logos, slug).toEqual(logos);
    }
    for (const slug of ['famicom', 'mega-drive', 'msx', 'zx-spectrum', 'commodore-64', 'atari-st', 'x68000', 'pc-98', 'wonderswan', 'lynx', 'game-boy-advance', 'pokemon-mini']) {
      expect(formatThemeRegistry.platforms[slug].layers?.logos?.length, slug).toBeGreaterThan(0);
    }
  });
});
