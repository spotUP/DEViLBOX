import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_FALLBACKS, CARD_LOGOS, FORMAT_THEME_PALETTES } from '@/generated/formatThemePalettes';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { FORMAT_REGISTRY } from '@/lib/import/formatRegistryData';
import { formatThemeRegistry, resolveTheme, themeSnapshot } from '../formatTheme';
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

  // Owner 2026-12-07: Neo Geo and Atari 2600 songs arrive as .fur / .vgm, so the sound chip keys the look.
  it('keys the Neo Geo and Atari 2600 cards from the sound chip, ahead of the file key', () => {
    const cardBg = (slug: string) => formatThemeRegistry.platforms[slug].colors?.bg;
    for (const key of ['fur.chip15', 'fur.chip16', 'fur.chip57', 'fur.chip58', 'fur.chip90', 'vgm.FurnaceOPNB']) {
      expect(resolve([key, key.slice(0, 3)]).colors.bg, key).toBe(cardBg('neo-geo'));
    }
    expect(resolve(['fur.chip21', 'fur.song', 'fur']).colors.bg).toBe(cardBg('atari-2600'));
    // Siblings keep their look: a Mega Drive or Game Boy .fur stays on the file key, .gym / .gbs on theirs.
    expect(resolve(['fur.chip2', 'fur']).colors.bg).toBe(resolve(['fur']).colors.bg);
    expect(resolve(['fur.chip6', 'fur']).colors.bg).toBe(resolve(['fur']).colors.bg);
    expect(resolve(['vgm.FurnaceOPM', 'vgm']).colors.bg).toBe(resolve(['vgm']).colors.bg);
    expect(resolve(['gym']).colors.bg).toBe(cardBg('mega-drive'));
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

  it('gives every card of the sheet a look, also the cards with no measured palette', () => {
    for (const [slug, f] of Object.entries(CARD_FALLBACKS)) {
      const look = formatThemeRegistry.platforms[slug];
      expect(look, slug).toBeDefined(); // a hand card or a device look keeps its own
      for (const key of f.formats) expect(formatThemeRegistry.platforms[formatThemeRegistry.formats[key]?.platform ?? ''], key).toBeDefined();
    }
    // A draft Amiga card: its own colours and Topaz, on the song's format key.
    const theme = resolve(['deltamusic1']);
    expect(theme.colors.bg).toBe(CARD_FALLBACKS['delta-music'].card.bg);
    expect(theme.layers?.font?.url).toBe('/fonts/topaz-unicode-ks13.ttf');
    // A measured palette or a hand card is never replaced by its fallback.
    expect(resolve(['nsf']).colors.bg).toBe('#e9e1cb');
  });

  it('reaches songs through the card to format key map, with keys the app can produce', () => {
    // card-formats.json: a Furnace system is keyed by its chip id, every other key is a registry format.
    const chips = new Set(Object.values(FurnaceDispatchPlatform).map((id) => `fur.chip${id}`));
    const registry = new Set(FORMAT_REGISTRY.map((f) => f.key.toLowerCase()));
    for (const [slug, f] of Object.entries(CARD_FALLBACKS)) {
      for (const key of f.formats) expect(chips.has(key) || registry.has(key), `${slug}: ${key}`).toBe(true);
    }
    // The chip key goes before the plain Furnace key, so a Virtual Boy song gets the Virtual Boy card.
    const cardBg = (slug: string) => formatThemeRegistry.platforms[slug].colors?.bg;
    expect(cardBg('virtual-boy')).not.toBe(resolve(['fur']).colors.bg);
    expect(resolve([`fur.chip${FurnaceDispatchPlatform.VBOY}`, 'fur']).colors.bg).toBe(cardBg('virtual-boy'));
    expect(resolve(['eupmini']).colors.bg).toBe(cardBg('fm-towns'));
  });

  it('carries the structure keys of a fallback card: vector screen, text shadow colour, chrome frame', () => {
    const layers = (slug: string) => formatThemeRegistry.platforms[slug].layers;
    expect(layers('vectrex')?.treatments).toContain('vector');
    expect(layers('jamcracker-pro')?.treatments).toContain('textShadow');
    expect(layers('jamcracker-pro')?.cssVars?.['--ft-text-shadow']).toBe('#000022');
    // A sunken chrome frame: dark edge first.
    const chip = CARD_FALLBACKS['chiptracker'].structure.panelBevel!;
    expect(layers('chiptracker')?.treatments).toContain('panelFrame');
    expect(layers('chiptracker')?.cssVars?.['--ft-panel-light']).toBe(chip[0]);
    expect(layers('chiptracker')?.cssVars?.['--ft-panel-dark']).toBe(chip[1]);
  });

  it('gives a card with no font the default face of the mock, and no bitmap grid font', () => {
    const mono = Object.entries(CARD_FALLBACKS).filter(([, f]) => f.structure.font === 'mono').map(([slug]) => slug);
    expect(mono.sort()).toEqual(['axs', 'digital-symphony', 'easytrax', 'sound-factory', 't0ast']);
    for (const slug of mono) {
      const look = formatThemeRegistry.platforms[slug];
      expect(look.layers?.font, slug).toBeUndefined();
      expect(look.layers?.treatments ?? [], slug).not.toContain('pixelFont');
      expect(look.colors?.monoFontFamily, slug).toContain('monospace');
    }
    for (const [slug, f] of Object.entries(CARD_FALLBACKS)) expect(f.structure.font, slug).toBeTruthy();
  });

  it('carries the chrome frame of a measured card: bars, value fields, pattern frame', () => {
    const layers = (slug: string) => formatThemeRegistry.platforms[slug].layers;
    for (const slug of ['ultimate-soundtracker', 'noisetracker', 'icetracker']) {
      expect(layers(slug)?.treatments, slug).toEqual(expect.arrayContaining(['barBevel', 'chromeBlock', 'panelFrame']));
      // Bars are raised (light first), the sunken pattern frame is the same pair turned round.
      expect(layers(slug)?.cssVars?.['--ft-bar-light'], slug).toBe(FORMAT_THEME_PALETTES.platforms[slug].chrome?.bevelLight);
      expect(layers(slug)?.cssVars?.['--ft-panel-light'], slug).toBe(layers(slug)?.cssVars?.['--ft-bar-dark']);
    }
    expect(layers('noisetracker')?.cssVars?.['--ft-text-shadow']).toBe('#444444');
    // ProTracker 2.3 keeps its own frame (pt23Look.ts): a pair here would raise its sunken pattern.
    expect(resolve(['mod']).layers?.cssVars?.['--ft-panel-light']).toBeUndefined();
  });

  it('carries grid and grad to the pattern renderer: row number format and text colour per row', () => {
    const snapshot = (slug: string) => themeSnapshot(resolve([Object.entries(formatThemeRegistry.formats).find(([, f]) => f.platform === slug)![0]]));
    expect(snapshot('octamed').rowNumber).toBe('dec3');
    expect(snapshot('oktalyzer').rowNumber).toBe('hex2');
    const fc = snapshot('future-composer');
    expect(fc.rowNumber).toBe('dec2');
    expect(fc.rowGrad).toHaveLength(11);
    expect(snapshot('noisetracker').rowNumber).toBeUndefined();
  });
});
