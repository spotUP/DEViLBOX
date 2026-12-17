import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_FALLBACKS, CARD_LOGOS, CARD_STRUCTURES, FORMAT_THEME_PALETTES } from '@/generated/formatThemePalettes';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { FORMAT_REGISTRY } from '@/lib/import/formatRegistryData';
import { detectFormat } from '@/lib/import/formatFilenameMatcher';
import { activeFormatThemeKey, floorChrome, formatThemeRegistry, furChipThemeKeys, headerThemeKeys, pt23LookRegistry, resolveTheme, themeSnapshot } from '../formatTheme';
import { themes } from '../useThemeStore';
import { FORMAT_CHAR_WIDTH, FORMAT_GUTTER_WIDTH, formatGutterWidth } from '@/components/tracker/formatChannelLayout';

const modern = themes.find((t) => t.id === 'modern')!;
const resolve = (keys: string[]) =>
  resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, formatThemeRegistry);

describe('card looks', () => {
  it('gives a platform card its colours, font and no device case', () => {
    const theme = resolve(['nsf']);
    expect(theme.colors.bg).toBe('#e9e1cb');
    expect(theme.layers?.device).toBeUndefined();
    expect(theme.layers?.treatments).toEqual(['pixelFont', 'pixelGrid']);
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
    const cardBg = (slug: string) => floorChrome(formatThemeRegistry.platforms[slug].colors ?? {}).bg; // chrome gets the floor
    for (const key of ['fur.chip15', 'fur.chip16', 'fur.chip57', 'fur.chip58', 'fur.chip90', 'vgm.FurnaceOPNB']) {
      expect(resolve([key, key.slice(0, 3)]).colors.bg, key).toBe(cardBg('neo-geo'));
    }
    expect(resolve(['fur.chip21', 'fur.song', 'fur']).colors.bg).toBe(cardBg('atari-2600'));
    // Owner decision 2026-12-07: a Mega Drive or Game Boy .fur gets its machine card, like .gym / .gbs.
    for (const id of [FurnaceDispatchPlatform.GENESIS, FurnaceDispatchPlatform.GENESIS_EXT]) {
      expect(resolve([`fur.chip${id}`, 'fur']).colors.bg, `chip ${id}`).toBe(cardBg('mega-drive'));
    }
    expect(resolve([`fur.chip${FurnaceDispatchPlatform.GB}`, 'fur']).colors.bg).toBe(resolve(['gbs']).colors.bg);
    expect(resolve(['gbs']).colors.bg).not.toBe(resolve(['fur']).colors.bg);
    // A sibling with no card of its own stays on the file key.
    expect(resolve(['vgm.FurnaceOPM', 'vgm']).colors.bg).toBe(resolve(['vgm']).colors.bg);
    expect(resolve(['gym']).colors.bg).toBe(cardBg('mega-drive'));
  });

  it('lays the editor structure over the generated palette', () => {
    const theme = resolve(['xm']);
    expect(theme.layers?.treatments).toEqual(['pixelFont', 'pixelGrid', 'buttonFace', 'bevel', 'labelText', 'sideList']); // pixelFont: the chrome font (vga) of palettes.json
    expect(theme.layers?.cssVars).toMatchObject({ '--ft-btn-bg': '#828286', '--ft-bevel-light': '#b2b2b6', '--ft-scope-trace': '#7d92aa' }); // bevel: the button face tone (THEME-BEVEL-TONE)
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
    const theme = resolve(['deltamusic2']);
    expect(theme.colors.bg).toBe(CARD_FALLBACKS['delta-music-ii'].card.chrome);
    expect(theme.layers?.font?.url).toBe('/fonts/topaz-unicode-ks13.ttf');
    // A measured palette or a hand card is never replaced by its fallback.
    expect(resolve(['nsf']).colors.bg).toBe('#e9e1cb');
  });

  it('reaches songs through the card to format key map, with keys the app can produce', () => {
    // card-formats.json: a Furnace system is keyed by its chip id, every other key is a registry format.
    const chips = new Set(Object.values(FurnaceDispatchPlatform).map((id) => `fur.chip${id}`));
    const registry = new Set(FORMAT_REGISTRY.map((f) => f.key.toLowerCase()));
    for (const [slug, f] of Object.entries(CARD_FALLBACKS)) {
      // `<registry key>.<variant>`: extension, prefix or header key (useFormatStore theme subscription).
      for (const key of f.formats) expect(chips.has(key) || registry.has(key.split('.')[0]), `${slug}: ${key}`).toBe(true);
    }
    // The chip key goes before the plain Furnace key, so a Virtual Boy song gets the Virtual Boy card.
    const cardBg = (slug: string) => floorChrome(formatThemeRegistry.platforms[slug].colors ?? {}).bg; // chrome gets the floor
    expect(cardBg('virtual-boy')).not.toBe(resolve(['fur']).colors.bg);
    expect(resolve([`fur.chip${FurnaceDispatchPlatform.VBOY}`, 'fur']).colors.bg).toBe(cardBg('virtual-boy'));
    expect(resolve(['eupmini']).colors.bg).toBe(cardBg('fm-towns'));
    // FM Towns draws in its own face, not the NEC stand-in.
    expect(resolve(['eupmini']).layers?.font?.url).toBe('/fonts/fmtowns.ttf');
  });

  it('reaches a card from the key the loader sets (TrackerSong.themeKey)', () => {
    // No extension and converted bytes: AmigaFormatParsers names the editor, useFormatStore puts the key first.
    const cardOf = (key: string) => formatThemeRegistry.formats[activeFormatThemeKey([key, 'mod']) ?? '']?.platform;
    expect(cardOf('sidmon1.bugmon')).toBe('bugmon');
    expect(cardOf('iffsmus.appetizer')).toBe('music-appetizer');
    expect(cardOf('mod.voices8')).toBe('voices-8');
  });

  it('reaches an editor card from the song file itself: header tag, tracker name, extension', () => {
    // The keys useFormatStore's theme subscription builds for a file: header key, `<key>.<extension>`, `<key>.<prefix>`, key.
    const keysOf = (path: string) => {
      const file = readFileSync(`public/data/songs/${path}`);
      const name = path.split('/').pop()!;
      const key = detectFormat(name)?.key;
      const parts = name.split('.');
      const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
      return key ? [...headerThemeKeys(key, bytes), `${key}.${parts[parts.length - 1]}`, `${key}.${parts[0]}`, key] : [];
    };
    const cardOf = (path: string) => formatThemeRegistry.formats[activeFormatThemeKey(keysOf(path)) ?? '']?.platform;
    expect(cardOf('startrekker-flt8/gidion graveland.mod')).toBe('startrekker'); // FLT8
    expect(cardOf('startrekker-am/amsyntdemo.mod')).toBe('startrekker'); // EXO4
    expect(cardOf('audio-sculpture/_unknown/turtle-ready.adsc')).toBe('audiosculpture');
    expect(cardOf('pretracker/the little things.prt')).toBe('pretracker');
    expect(cardOf('delta-music-2/anthrox_intro.dm2')).toBe('delta-music-ii');
    expect(cardOf('sunvox/last blow.sunvox')).toBe('sunvox');
    // Owner 2026-12-07: MED card for MMD0, OctaMED card for MMD1 and later. The header decides, not the
    // name: `funky nightmare.mmd1` is MMD1, and `med.sadman` sits in the mmd0 folder but is MMD1 too.
    expect(cardOf('octamed-mmd0/universal monsters - title.mmd0')).toBe('med'); // MMD0
    expect(cardOf('octamed-mmd1/funky nightmare.mmd1')).toBe('octamed'); // MMD1
    expect(cardOf('octamed-mmd0/med.sadman')).toBe('octamed'); // MMD1
    expect(cardOf('octamed-mmd3/bounty hunter - outro (remixed).mmd3')).toBe('octamed'); // MMD3
    // Sharp X1: an S98 v3 log whose tag block says `system=` X1. The repo has no X1 log, so the tag is built
    // here; the real PC-9801 log and the untagged v1 log must stay off the card.
    const s98 = new Uint8Array(64);
    new DataView(s98.buffer).setUint32(0x10, 32, true);
    s98.set([...'[S98]system=SHARP X1 turbo\n'].map((c) => c.charCodeAt(0)), 32);
    expect(formatThemeRegistry.formats[activeFormatThemeKey([...headerThemeKeys('s98', s98.buffer), 's98']) ?? '']?.platform).toBe('sharp-x1');
    expect(cardOf('s98/hiouden 10.s98')).not.toBe('sharp-x1'); // system=PC-9801
    expect(cardOf('s98/carat-01.s98')).not.toBe('sharp-x1'); // v1, no tag block
    // Game Boy Color: a Furnace Game Boy chip flagged CGB. The repo's Game Boy songs are DMG (chipType 0 or
    // unset) or AGB (3, spreadtro.fur) and keep the Game Boy card.
    const gb = FurnaceDispatchPlatform.GB;
    const furCard = (flags?: string) => formatThemeRegistry.formats[activeFormatThemeKey([...furChipThemeKeys(gb, flags), 'fur']) ?? '']?.platform;
    expect(furCard('chipType=1\nnoAntiClick=false\n')).toBe('game-boy-color');
    expect(furCard('chipType=2\n')).toBe('game-boy-color');
    expect(furCard('chipType=0\n')).toBe('game-boy');
    expect(furCard('chipType=3\n')).toBe('game-boy');
    expect(furCard()).toBe('game-boy');
    // Handhelds (owner 2026-12-09): each chip key reaches its device case. A Furnace Game Boy Advance song
    // is a Game Boy chip plus a GBA sample chip (misc/navi_clash_GBA.fur: 0x04 + 0xd7), so the chip list decides.
    const P = FurnaceDispatchPlatform;
    const device = (keys: string[]) => resolve([...keys, 'fur']).layers?.device;
    expect(device(furChipThemeKeys(gb, 'chipType=1\n'))).toBe('cgb');
    expect(device(furChipThemeKeys(P.SWAN))).toBe('wsw');
    expect(device(furChipThemeKeys(P.LYNX))).toBe('lynx');
    expect(device(furChipThemeKeys(P.GBA_DMA))).toBe('gba');
    expect(device(furChipThemeKeys(gb, 'chipType=3\n', [gb, P.GBA_DMA]))).toBe('gba');
    expect(device(furChipThemeKeys(gb, 'chipType=3\n', [gb, P.GBA_MINMOD]))).toBe('gba');
    expect(device(furChipThemeKeys(gb, 'chipType=3\n', [gb]))).toBe('dmg');
    // The ProTracker 2.3 layout card: a real M.K. MOD lands on it.
    const modKeys = keysOf('mod/break the box.mod');
    expect(formatThemeRegistry.platforms['protracker-2-3-devilbox-layout']?.layers?.treatments).toContain('panelBevel');
    expect(pt23LookRegistry().formats[activeFormatThemeKey(modKeys, pt23LookRegistry()) ?? '']?.platform).toBe('protracker-2-3-devilbox-layout');
    expect(cardOf('mod/break the box.mod')).toBe('protracker-2-3');
    // A MilkyTracker XM header (tracker name at 38); a plain M.K. MOD and a FastTracker XM keep their cards.
    const xm = new Uint8Array(80);
    xm.set([...'MilkyTracker        '].map((c) => c.charCodeAt(0)), 38);
    expect(headerThemeKeys('xm', xm.buffer)).toEqual(['xm.milkytracker']);
    expect(formatThemeRegistry.formats['xm.milkytracker']?.platform).toBe('milkytracker');
    xm.set([...'FastTracker v2.00   '].map((c) => c.charCodeAt(0)), 38);
    expect(activeFormatThemeKey([...headerThemeKeys('xm', xm.buffer), 'xm'])).toBe('xm');
    expect(headerThemeKeys('s3m', xm.buffer)).toEqual([]);
  });

  it('carries the structure keys of a fallback card: vector screen, text shadow colour, chrome frame', () => {
    const layers = (slug: string) => formatThemeRegistry.platforms[slug].layers;
    expect(layers('vectrex')?.treatments).toContain('vector');
    expect(layers('jamcracker-pro')?.treatments).toContain('textShadow');
    expect(layers('jamcracker-pro')?.cssVars?.['--ft-text-shadow']).toBe('#000022');
    // A sunken chrome frame: dark edge first.
    const chip = CARD_STRUCTURES['chiptracker'].panelBevel!;
    expect(layers('chiptracker')?.treatments).toContain('panelFrame');
    expect(layers('chiptracker')?.cssVars?.['--ft-panel-light']).toBe(chip[0]);
    expect(layers('chiptracker')?.cssVars?.['--ft-panel-dark']).toBe(chip[1]);
  });

  it('gives a card with no font the default face of the mock, and no bitmap grid font', () => {
    const mono = Object.entries(CARD_FALLBACKS).filter(([, f]) => f.structure.font === 'mono').map(([slug]) => slug);
    expect(mono.sort()).toEqual(['axs', 'digital-symphony', 'easytrax', 't0ast']);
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

  it('carries the chrome font and button bevel of a measured card, and hand keys still win', () => {
    const p = (slug: string) => formatThemeRegistry.platforms[slug];
    // Chrome `font` of palettes.json: pt, vga, atarist, and the three Topaz classes on one file.
    expect(p('noisetracker').layers?.font?.url).toBe('/fonts/pt2.ttf');
    expect(p('openmpt').layers?.font?.url).toBe('/fonts/ibm-vga-8x16.ttf');
    expect(p('tcb-tracker').layers?.font?.url).toBe('/fonts/atarist.ttf');
    for (const slug of ['ahx', 'octamed', 'sonic-arranger']) expect(p(slug).layers?.font?.url, slug).toBe('/fonts/topaz-unicode-ks13.ttf');
    // Amiga editors sit on the one-pixel grid like the SID editors: one topaz size, 16 px rows
    for (const slug of ['ahx', 'octamed', 'sonic-arranger']) expect(p(slug).layers?.treatments, slug).toContain('pixelGrid');
    expect(p('noisetracker').colors?.fontFamily).toBe("'PT2', monospace");
    // Chrome bevel pair: raised buttons, light first.
    for (const slug of ['noisetracker', 'openmpt', 'renoise']) {
      const chrome = FORMAT_THEME_PALETTES.platforms[slug].chrome;
      expect(p(slug).layers?.treatments, slug).toContain('bevel');
      expect(p(slug).layers?.cssVars?.['--ft-bevel-light'], slug).toBe(chrome?.bevelLight);
      expect(p(slug).layers?.cssVars?.['--ft-bevel-dark'], slug).toBe(chrome?.bevelDark);
    }
    // OctaMED v4 pens (octamedic palette.rs:34-36): SHINE CCC over SHADOW 667, light top and right.
    expect(p('octamed').layers?.treatments).toEqual(expect.arrayContaining(['bevel', 'bevelTopRight', 'buttonFace']));
    expect(p('octamed').layers?.cssVars?.['--ft-bevel-light']).toBe('#cccccc');
    expect(p('octamed').layers?.cssVars?.['--ft-bevel-dark']).toBe('#666677');
    // A hand `btnBevel` (EDITOR_STRUCTURE) stays over the chrome pair.
    expect(p('digitrakker').layers?.cssVars?.['--ft-bevel-light']).toBe('#557dbe');
  });

  it('rims the painted knob in the text ink when the bevel is flat, so it does not vanish into the panel', () => {
    // GoatTracker 2 had panel and both bevel inks #adadad (GTU-THEME-KNOBS-BROKEN); since THEME-PALETTE-ALL its bevels differ, so no rim.
    expect(formatThemeRegistry.platforms['goattracker-2'].layers?.cssVars?.['--ft-knob-rim']).toBeUndefined();
    for (const [slug, t] of Object.entries(formatThemeRegistry.platforms)) {
      const v = t.layers?.cssVars ?? {};
      if (!t.layers?.treatments?.includes('bevel')) continue;
      const flat = v['--ft-bevel-light']?.toLowerCase() === v['--ft-bevel-dark']?.toLowerCase();
      expect(v['--ft-knob-rim'], slug).toBe(flat ? 'var(--color-text)' : undefined);
    }
    expect(readFileSync('src/styles/card-look.css', 'utf8')).toMatch(/background: var\(--ft-knob-rim, var\(--ft-bevel-light/);
  });

  it('names the fixed hardware palette of a card and the list colour of a device card', () => {
    expect(formatThemeRegistry.platforms['vic-20'].layers?.treatments).toContain('strict');
    for (const [slug, side] of [['game-boy', '#8bac0f'], ['game-boy-color', '#22252d']] as const) {
      expect(formatThemeRegistry.platforms[slug].layers?.treatments, slug).toContain('sideList');
      expect(formatThemeRegistry.platforms[slug].layers?.cssVars?.['--ft-side-bg'], slug).toBe(side);
    }
  });

  it('carries grid and grad to the pattern renderer: row number format and text colour per row', () => {
    const snapshot = (slug: string) => themeSnapshot(resolve([Object.entries(formatThemeRegistry.formats).find(([, f]) => f.platform === slug)![0]]));
    expect(snapshot('octamed').rowNumber).toBe('dec3');
    expect(snapshot('oktalyzer').rowNumber).toBe('hex2');
    const fc = snapshot('future-composer');
    expect(fc.rowNumber).toBe('dec2');
    expect(fc.rowGrad).toHaveLength(11);
    expect(snapshot('noisetracker').rowNumber).toBeUndefined();
    expect(snapshot('tfmx-editor').rowNumber).toBe('hex4');
  });

  it('widens the row-number gutter with the digit count the theme asks for', () => {
    expect(formatGutterWidth(undefined)).toBe(FORMAT_GUTTER_WIDTH);
    expect(formatGutterWidth('dec3')).toBe(FORMAT_GUTTER_WIDTH);
    expect(formatGutterWidth('hex4')).toBe(FORMAT_GUTTER_WIDTH + FORMAT_CHAR_WIDTH);
  });

  // Owner decision 2026-12-08: every bitmap look draws large text in a redrawn 2x face, never the cell face scaled.
  it('gives every bitmap look PT2Big as its large face at 2x', () => {
    const css = ['card-look', 'device-look', 'pt23-components'].map((f) => readFileSync(`src/styles/${f}.css`, 'utf8')).join('\n');
    const looks = { ...formatThemeRegistry.platforms, ...formatThemeRegistry.formats };
    let n = 0;
    for (const [key, d] of Object.entries(looks)) {
      const font = d.layers?.font;
      if (!font?.url) continue; // no bitmap face (mono)
      n++;
      const vars0 = d.layers?.cssVars;
      if (d.layers?.treatments?.includes('pixelGrid')) { // one text size on a pixel-grid machine: no large face
        expect(vars0?.['--ft-font-large'], key).toBeUndefined();
        continue;
      }
      expect(font.big, key).toBeTruthy();
      expect(font.big!.family, `${key} big face is PT2Big (no real big font)`).toMatch(/^'PT2Big'/);
      const vars = d.layers?.cssVars;
      if (vars?.['--ft-font-large'] === undefined) { // the PT2.3 look sets them in pt23-components.css
        expect(css, key).toContain(`--ft-font-large: ${font.big!.family}; --ft-font-large-scale: 2;`);
      } else {
        expect(vars['--ft-font-large'], key).toBe(font.big!.family);
        expect(vars['--ft-font-large-scale'], key).toBe('2');
      }
      expect(existsSync(`public${font.big!.url}`), font.big!.url).toBe(true);
      const family = font.big!.family.split(',')[0].trim();
      expect(css, `${key} @font-face ${family}`).toContain(`font-family: ${family}; src: url('${font.big!.url}')`);
    }
    expect(n).toBeGreaterThan(10);
  });

  // Owner decision 2026-12-13: every retro skin uses one art-pixel size, controls carry the look's --ft-border, labels none.
  it("puts every bitmap look on the pixel grid with each look's control border and borderless labels", () => {
    const looks = { ...formatThemeRegistry.platforms, ...formatThemeRegistry.formats };
    let n = 0;
    for (const [key, d] of Object.entries(looks)) {
      if (!d.layers?.font?.url || d.layers.device || d.layers.treatments?.includes('panelBevel')) continue; // a device case scales its own screen; PT2.3 keeps its 8/12 rows (pt23Look.ts)
      n++;
      expect(d.layers.treatments, key).toContain('pixelGrid');
      const vars = d.layers.cssVars;
      expect(vars?.['--ft-font-row'], `${key} row is the cell, a whole multiple of the art pixel`).toBe(vars?.['--ft-font-px']);
      expect(Number.isInteger(Number(vars?.['--ft-px'] ?? '1')), `${key} art pixel is whole`).toBe(true);
    }
    expect(n).toBeGreaterThan(10);
    const css = readFileSync('src/styles/card-look.css', 'utf8').replace(/\s+/g, ' ');
    const grid = '[data-format-treatments~="pixelGrid"]';
    const both = `:is(${grid}, [data-format-treatments~="panelBevel"])`;
    expect(css).toMatch(new RegExp(`${grid.replace(/[[\]~]/g, '\\$&')} body :is\\(button, [^{]*select, textarea, input:not\\([^{]*\\{ border-width: var\\(--ft-border\\) !important; border-style: solid !important; \\}`));
    expect(css).toContain(`${both} body :is(label, [data-ui="badge"], span.instrument-badge, .instrument-badge--role > span) { border-width: 0 !important; }`);
    expect(css).toContain(`${both} body :is([data-ui="badge"], span.instrument-badge, .instrument-badge--role > span) { padding: 2px 4px !important; font-weight: 400 !important; }`);
    expect(css).toContain(`${both} body svg.lucide { width: 16px !important; height: 16px !important;`);
  });
});
