/**
 * Structural part of the design cards (owner 2026-12-07): fonts, button faces and bevels,
 * list colours, label colours and glyph treatments of the cards in
 * thoughts/shared/design/editor-palettes/palettes.json (`cards` array, drawn by index.html).
 *
 * Two kinds of card live here:
 *  - platform cards (Famicom, Commodore 64, Atari ST ...): colours and fonts from palettes.json
 *    (generated CARD_FALLBACKS), built with the device card builder; four get a hardware case here.
 *  - editor cards: colours come from the generated registry; this module only adds the
 *    layers (font, treatments, CSS variables) the generator does not carry.
 *
 * CSS: src/styles/card-look.css, keyed on `data-format-treatments`. ProTracker 2.3 is not
 * here (src/stores/pt23Look.ts). Black is `#1c1c1c` on cards that are not `rawBlack` in the
 * mock, as the mock draws them.
 */
import { CARD_FALLBACKS, CARD_KEYS, CARD_LOGOS, CARD_STRUCTURES } from '@generated/formatThemePalettes';
import { largeFontVars, look, PT2_BIG_FONT, type DeviceCard } from './deviceLooks';
import type { FormatThemeDescriptor, FormatThemeLayers, FormatThemeRegistry, FormatThemeTreatment } from './formatTheme';

type CardFont = 'pt' | 'ps2p' | 'pet' | 'atari8' | 'atarist' | 'zx' | 'msx' | 'nec' | 'vga' | 'topaz' | 'unscii' | 'x68k' | 'pc98' | 'towns' | 'mono';
type Pair = readonly [light: string, dark: string];

/** The mock's structural keys of one card (mock names; `dkin` is `darkInput`). */
export interface CardStructure {
  font?: CardFont;
  /** One virtual screen pixel in CSS px (integer): every length, border and glyph pixel is a multiple of it, one text size (treatment `pixelGrid`). */
  px?: number;
  bevel?: Pair; btnBevel?: Pair;
  btnBg?: string; btnBorder?: string; btnText?: string;
  /** OctaMED v4 bevel direction: light top and right, dark bottom and left, 2 px sides. */
  bevelTopRight?: boolean;
  flat?: boolean; echo?: boolean; textShadow?: boolean; inBevel?: boolean; darkInput?: boolean;
  labelText?: string; scope?: string; sideBg?: string; sideText?: string;
  panelBevel?: Pair; panelGap?: string;
  /** Chrome `frame` of palettes.json, as the mock's chromeKeys derives it: a raised bevel on every bar, and the `cb` block rules. */
  barBevel?: Pair; cb?: boolean;
  /** `grid`: the mock's pattern layout of the real editor (LAY); the app carries its row number format. `grad`: text colour per row around the current row. */
  grid?: keyof typeof GRID_ROW_NUMBERS; grad?: readonly string[];
  /** `shadow`: the text shadow colour (mock `shadow`, chrome `textShadow`). `vector`: the mock's `screen:'vector'`. */
  shadow?: string; vector?: boolean;
  /** Hardware case details (owner 2026-12-07): CSS background layers behind the top bar and the toolbar. */
  caseTop?: string; caseFront?: string;
  /** Hardware details on the screens (pattern, scopes): CSS background layers and inset box shadows of an overlay. */
  screenTrim?: string; screenFrame?: string;
}

type LayerFont = NonNullable<FormatThemeLayers['font']>;

/**
 * Row numbers of the mock's pattern layouts (index.html `LAY`). Columns, headers and position tables of those
 * layouts come from the format's own channel layout, not from the look.
 * The row-number gutter widens with the digit count (formatChannelLayout formatGutterWidth).
 */
const GRID_ROW_NUMBERS = {
  fc: 'dec2', ahx: 'dec2', med: 'dec3', okt: 'hex2', fred: 'dec3', sa: 'dec3', tfmx: 'hex4', ml: 'hex2', sym: 'dec3', ma: 'dec2', mms: 'dec2',
} as const satisfies Record<string, NonNullable<FormatThemeLayers['rowNumber']>>;

/** The mock's default face, for a card with no font key: no bitmap font, so no `pixelFont` and no grid font. */
const MONO = 'ui-monospace, Menlo, monospace';

/**
 * Bitmap fonts, each at the size where one font pixel is one screen pixel
 * (thoughts/shared/design/editor-palettes/fonts/FONT_SOURCES.md; licences beside the files in public/fonts).
 * `nec` stands in for the X68000 and Sharp X1 cards too: their font (x68k-cgrom8.ttf) has no licence.
 */
const FONTS: Record<Exclude<CardFont, 'mono'>, LayerFont> = {
  pt: { family: "'PT2', monospace", cellPx: 8, rowPx: 12, url: '/fonts/pt2.ttf', big: PT2_BIG_FONT }, // @font-face in pt23-components.css
  ps2p: { family: "'PressStart2P', monospace", cellPx: 8, rowPx: 12, url: '/fonts/pressstart2p.ttf', big: PT2_BIG_FONT },
  // Unscii8 (same 8 px cell) draws the glyphs PETSCII lacks (arrows, bars), so no fallback glyph breaks the pixel grid.
  pet: { family: "'X16Petscii', 'Unscii8', monospace", cellPx: 8, rowPx: 12, uppercase: true, url: '/fonts/x16-petscii.ttf', big: PT2_BIG_FONT },
  atari8: { family: "'Atari8', monospace", cellPx: 8, rowPx: 12, url: '/fonts/atari8.ttf', big: PT2_BIG_FONT },
  atarist: { family: "'AtariST', monospace", cellPx: 16, rowPx: 16, url: '/fonts/atarist.ttf', big: PT2_BIG_FONT },
  zx: { family: "'ZXSpectrum', monospace", cellPx: 16, rowPx: 16, url: '/fonts/zxspectrum.ttf', big: PT2_BIG_FONT },
  msx: { family: "'MSX1', monospace", cellPx: 8, rowPx: 12, url: '/fonts/msx.woff2', big: PT2_BIG_FONT },
  nec: { family: "'NecApc3', monospace", cellPx: 8, rowPx: 12, url: '/fonts/nec-apc3.ttf', big: PT2_BIG_FONT },
  vga: { family: "'IbmVga8x16', monospace", cellPx: 16, rowPx: 16, url: '/fonts/ibm-vga-8x16.ttf', big: PT2_BIG_FONT },
  topaz: { family: "'TopazUnicode', monospace", cellPx: 16, rowPx: 16, url: '/fonts/topaz-unicode-ks13.ttf', big: PT2_BIG_FONT },
  unscii: { family: "'Unscii8', monospace", cellPx: 8, rowPx: 12, url: '/fonts/unscii-8.ttf', big: PT2_BIG_FONT },
  // FM Towns: the int10h FMTowns 8x8 face (CC BY-SA 4.0, int10h-LICENSE.txt), same metrics as `nec`.
  towns: { family: "'FMTowns', monospace", cellPx: 8, rowPx: 12, url: '/fonts/fmtowns.ttf', big: PT2_BIG_FONT },
  // shortcut: the X68000 (and Sharp X1, same class) and PC-98 cards have no licensed font file, `nec` stands in; give each its own entry when a licensed file lands.
  get x68k() { return this.nec; },
  get pc98() { return this.nec; },
};

/** The card's face as theme colours: the mock's default face is no bitmap font, it only names the families. */
const fontColors = (s: CardStructure) => (s.font === 'mono' ? { fontFamily: MONO, monoFontFamily: MONO } : s.font ? { fontFamily: FONTS[s.font].family } : {});

/** Card structure to theme layers: one treatment per CSS rule group in card-look.css. */
function layersOf(s: CardStructure): FormatThemeLayers {
  const treatments: FormatThemeTreatment[] = [];
  const cssVars: Record<`--ft-${string}`, string> = {};
  const font = s.font && s.font !== 'mono' ? FONTS[s.font] : undefined;
  // Every bitmap face sits on one virtual-pixel grid (`pixelGrid`, 1 CSS px per machine pixel unless the card sets `px`):
  // owner 2026-12-13, "our retro skins use different pixel sizes" - one art pixel for text, icons, borders and gaps.
  const px = s.px ?? (font ? 1 : undefined);
  if (font) {
    treatments.push('pixelFont');
    cssVars['--ft-font-px'] = `${font.cellPx}px`;
    // a pixel-grid machine draws text rows edge to edge (C64: 40x25 cells of 8x8, no line gap)
    cssVars['--ft-font-row'] = `${px ? font.cellPx : font.rowPx ?? font.cellPx}px`;
    if (font.uppercase) cssVars['--ft-case'] = 'uppercase';
    if (!px) Object.assign(cssVars, largeFontVars(font)); // a pixel-grid machine has one text size
  }
  if (px) {
    treatments.push('pixelGrid');
    cssVars['--ft-px'] = String(px);
  }
  if (s.btnBg || s.btnBorder || s.btnText) {
    treatments.push('buttonFace');
    if (s.btnBg) cssVars['--ft-btn-bg'] = s.btnBg;
    if (s.btnBorder) cssVars['--ft-btn-border'] = s.btnBorder;
    if (s.btnText) cssVars['--ft-btn-text'] = s.btnText;
  }
  const bevel = s.btnBevel ?? s.bevel;
  if (bevel) {
    treatments.push('bevel');
    cssVars['--ft-bevel-light'] = bevel[0];
    cssVars['--ft-bevel-dark'] = bevel[1];
    // A flat bevel is the panel's own colour: a painted knob rimmed in it vanishes into the panel, so its rim takes the text ink.
    if (bevel[0].toLowerCase() === bevel[1].toLowerCase()) cssVars['--ft-knob-rim'] = 'var(--color-text)';
  }
  if (s.bevelTopRight) treatments.push('bevelTopRight');
  if (s.flat) treatments.push('flat');
  if (s.echo) treatments.push('echo');
  if (s.textShadow || s.shadow) treatments.push('textShadow');
  if (s.shadow) cssVars['--ft-text-shadow'] = s.shadow;
  if (s.vector) treatments.push('vector');
  if (s.inBevel) treatments.push('insetInput');
  if (s.darkInput) treatments.push('darkInput');
  if (s.labelText) { treatments.push('labelText'); cssVars['--ft-label-text'] = s.labelText; }
  if (s.sideBg || s.sideText) {
    treatments.push('sideList');
    if (s.sideBg) cssVars['--ft-side-bg'] = s.sideBg;
    if (s.sideText) cssVars['--ft-side-text'] = s.sideText;
  }
  if (s.scope) cssVars['--ft-scope-trace'] = s.scope;
  if (s.panelBevel) {
    treatments.push('panelFrame');
    cssVars['--ft-panel-light'] = s.panelBevel[0];
    cssVars['--ft-panel-dark'] = s.panelBevel[1];
  }
  if (s.barBevel) {
    treatments.push('barBevel');
    cssVars['--ft-bar-light'] = s.barBevel[0];
    cssVars['--ft-bar-dark'] = s.barBevel[1];
  }
  if (s.cb) treatments.push('chromeBlock');
  if (s.panelGap) { treatments.push('panelGap'); cssVars['--ft-panel-gap'] = s.panelGap; }
  if (s.caseTop || s.caseFront || s.screenTrim || s.screenFrame) {
    treatments.push('caseTrim');
    if (s.caseTop) cssVars['--ft-case-top'] = s.caseTop;
    if (s.caseFront) cssVars['--ft-case-front'] = s.caseFront;
    if (s.screenTrim) cssVars['--ft-screen-trim'] = s.screenTrim;
    if (s.screenFrame) cssVars['--ft-screen-frame'] = s.screenFrame;
  }
  return {
    ...(treatments.length ? { treatments } : {}), ...(font ? { font } : {}), cssVars,
    ...(s.grid ? { rowNumber: GRID_ROW_NUMBERS[s.grid] } : {}), ...(s.grad ? { rowGrad: s.grad } : {}),
  };
}

/** A platform card: the device card colours without a case, plus the card's own structure. */
function platform(c: DeviceCard, s: CardStructure): FormatThemeDescriptor {
  // The device is dropped below: only roles, chrome and colours are reused. The case-print accents are dropped too
  // (THEME-TOKEN-MAP): with no case, the accent and the selected-row text come from the card's cursor (chromeColors).
  const { accent: _a, accentSecondary: _s, accentHighlight: _h, textInverse: _i, ...deviceColors } = look('dmg', c).colors ?? {};
  const base = { ...look('dmg', c), colors: deviceColors };
  const layers = layersOf(s);
  // `strict` (fixed hardware palette): the colours come from look(); the treatment names it for the CSS.
  if (c.strict) layers.treatments = ['strict', ...(layers.treatments ?? [])];
  return {
    ...base,
    colors: { ...base.colors, ...fontColors(s) },
    layers: { ...layers, cssVars: { '--ft-scope-trace': c.note, ...layers.cssVars } },
  };
}

/**
 * Hardware details of four consoles (owner 2026-12-07), the Game Boy treatment without a handheld case:
 * case surface behind the bars, a trim on the screens, buttons in the machine's own button colours.
 * Colours are the card's own plus the case plastics; card-look.css (`caseTrim`) only places them.
 */
const HARDWARE: Record<'megaDrive' | 'neoGeo' | 'zx' | 'vcs', CardStructure> = {
  // Gloss black body, chrome line over the red stripe, black pad buttons.
  megaDrive: {
    font: 'ps2p', btnBg: '#1c1c20', btnBorder: '#4a4a52', btnText: '#ffffff', btnBevel: ['#55555e', '#000000'],
    caseTop: 'linear-gradient(#e60012 0 0) 0 100%/100% 2px no-repeat, linear-gradient(#8a8a96 0 0) 0 calc(100% - 3px)/100% 1px no-repeat, linear-gradient(#2c2c30, #111111 45%)',
    caseFront: 'repeating-linear-gradient(0deg, #ffffff0a 0 1px, transparent 1px 4px)',
    screenFrame: 'inset 0 -2px 0 #e60012, inset 0 0 0 1px #8a8a96',
  },
  // Black console with gold trim; the four button colours (A red, B yellow, C green, D blue) as one strip.
  neoGeo: {
    font: 'ps2p', btnBg: '#1c1c1c', btnBorder: '#e2b43a', btnText: '#e2b43a', btnBevel: ['#e2b43a', '#8a6a1c'],
    caseTop: 'linear-gradient(90deg, #d4262c 0 25%, #e2b43a 0 50%, #3aa85c 0 75%, #3a82d8 0) 0 100%/100% 2px no-repeat, linear-gradient(#36363c, #26262b 50%)',
    caseFront: 'linear-gradient(#e2b43a 0 0) 0 100%/100% 1px no-repeat',
    screenTrim: 'linear-gradient(90deg, #d4262c 0 25%, #e2b43a 0 50%, #3aa85c 0 75%, #3a82d8 0) 0 100%/100% 2px no-repeat',
    screenFrame: 'inset 0 0 0 1px #e2b43a',
  },
  // Black case, the rainbow band across its right corner, grey rubber keys; the band again along the screens.
  zx: {
    font: 'zx', btnBg: '#6f7480', btnBorder: '#3c3f47', btnText: '#ffffff', btnBevel: ['#9a9fab', '#3c3f47'],
    caseTop: 'linear-gradient(115deg, transparent 0 60px, #d70000 0 72px, #d7d700 0 84px, #00d700 0 96px, #00d7d7 0 108px, transparent 0) 100% 0/160px 100% no-repeat',
    caseFront: 'linear-gradient(#d70000 0 25%, #d7d700 0 50%, #00d700 0 75%, #00d7d7 0) 0 100%/100% 4px no-repeat',
    screenFrame: 'inset 0 -2px 0 #00d7d7, inset 0 -4px 0 #00d700, inset 0 -6px 0 #d7d700, inset 0 -8px 0 #d70000',
  },
  // Ribbed black top, woodgrain front, orange line of the switch panel, aluminium switches.
  vcs: {
    font: 'atari8', btnBg: '#b9bcc0', btnBorder: '#6c6f73', btnText: '#1c1c1c', btnBevel: ['#eceef0', '#6c6f73'],
    caseTop: 'linear-gradient(#cf7a3a 0 0) 0 100%/100% 1px no-repeat, repeating-linear-gradient(#2a2a2a 0 2px, #101010 2px 4px)',
    caseFront: 'repeating-linear-gradient(178deg, #3a2616 0 3px, #2a1c12 3px 5px, #4a2e18 5px 9px, #2a1c12 9px 11px)',
    screenFrame: 'inset 0 0 0 3px #3a2616, inset 0 0 0 4px #cf7a3a',
  },
};

/** Hardware case structure laid over four platform cards; the cards' own colours and fonts come from palettes.json (CARD_FALLBACKS). */
const PLATFORM_HARDWARE: Record<string, CardStructure> = {
  'mega-drive': HARDWARE.megaDrive,
  'neo-geo': HARDWARE.neoGeo, // no loadable format maps to Neo Geo or Atari 2600 yet; the looks are registered so a format key can point at them
  'atari-2600': HARDWARE.vcs,
  'zx-spectrum': HARDWARE.zx,
};

/**
 * Format keys (FORMAT_REGISTRY) of the platform cards. `fur` and `vgm` cover many systems: those two are
 * keyed by the song's first sound chip (useFormatStore pushes `fur.chip<Furnace system id>` and
 * `vgm.<first instrument synth type>`, lower case).
 */
const PLATFORM_FORMATS: Record<string, FormatThemeDescriptor> = {
  nsf: { platform: 'famicom' },
  spc: { platform: 'super-famicom' },
  gym: { platform: 'mega-drive' },
  'fur.chip2': { platform: 'mega-drive' }, // FurnaceDispatchPlatform.GENESIS: a Mega Drive .fur, keyed by chip like Neo Geo
  'fur.chip3': { platform: 'mega-drive' }, // GENESIS_EXT
  hes: { platform: 'pc-engine' },
  c64sid: { platform: 'commodore-64' },
  sap: { platform: 'atari-8-bit' },
  ym: { platform: 'atari-st' },
  sndh: { platform: 'atari-st' },
  ay: { platform: 'zx-spectrum' },
  kss: { platform: 'msx' },
  mdx: { platform: 'x68000' },
  pmd: { platform: 'pc-98' },
  s98: { platform: 'pc-98' },
  // YM2610 (Neo Geo): FurnaceDispatchPlatform YM2610_CRAP 15, _CRAP_EXT 16, _FULL 57, _FULL_EXT 58, _CSM 90.
  'fur.chip15': { platform: 'neo-geo' },
  'fur.chip16': { platform: 'neo-geo' },
  'fur.chip57': { platform: 'neo-geo' },
  'fur.chip58': { platform: 'neo-geo' },
  'fur.chip90': { platform: 'neo-geo' },
  'vgm.furnaceopnb': { platform: 'neo-geo' },
  'fur.chip21': { platform: 'atari-2600' }, // TIA; the VGM format has no TIA chip
};

/** Non-colour structure of the editor cards (font, flat, ...), keyed by platform slug. Every colour lives in palettes.json `cards` (generated into CARD_STRUCTURES). */
const EDITOR_STRUCTURE: Record<string, CardStructure> = {
  'ultimate-soundtracker': { darkInput: true },
  noisetracker: { darkInput: true },
  octamed: { font: 'topaz', darkInput: true, bevelTopRight: true },
  oktalyzer: { font: 'topaz', flat: true },
  'future-composer': { font: 'topaz' },
  'fred-editor': { font: 'topaz' },
  'impulse-tracker-2': { font: 'vga' },
  openmpt: { inBevel: true },
  furnace: { font: 'vga' },
  'goattracker-2': { font: 'pet' },
  'sid-factory-ii': { font: 'pet' },
  'vortex-tracker-ii': { font: 'zx' },
  'scream-tracker-3': { shadow: '#716748' }, // border #6d6345 lightened in hue: 3:1 from the label text #1f1a0c
  'scream-tracker-2': { font: 'vga' },
  'soundtracker-pro-ii': { font: 'topaz' },
  deflemask: { font: 'vga' },
  'madtracker-2': { font: 'vga' },
  cheesecutter: { font: 'pet' },
  'sid-wizard': { font: 'pet' },
  digibooster: { font: 'topaz' },
  soundmon: { font: 'topaz' },
  'art-of-noise': { font: 'topaz' },
  'game-music-creator': { font: 'topaz' },
  'face-the-music': { font: 'topaz' },
  sawteeth: { font: 'topaz', flat: true },
  'music-maker-dire-cracks': { font: 'topaz' },
  jaytrax: { font: 'vga' },
  monotone: { font: 'vga', flat: true },
  stonetracker: { font: 'topaz' },
  'tfm-music-maker': { flat: true },
  'nerdtracker-ii': { font: 'vga', flat: true },
  'composer-669': { font: 'vga' },
  multitracker: { font: 'vga' },
  'farandole-composer': { font: 'vga' },
  'ultra-tracker': { font: 'vga' },
  'disorder-tracker-2': { font: 'vga' },
  'fm-tracker': { font: 'vga' },
  'sound-master': { font: 'topaz' },
  'sound-fx': { font: 'topaz' },
  'jamcracker-pro': { font: 'topaz' },
  'digital-sound-studio': { font: 'topaz' },
  'zound-monitor': { font: 'topaz' },
  'the-musical-enlightenment': { font: 'topaz' },
};

/** The registry with the platform cards added and the editor cards' structure laid over their palettes. */
export function withCardLooks(base: FormatThemeRegistry): FormatThemeRegistry {
  const platforms: Record<string, FormatThemeDescriptor> = { ...base.platforms };
  // Generated keys (chrome frame, grid, grad) under the hand keys of the same card.
  for (const slug of new Set([...Object.keys(CARD_STRUCTURES), ...Object.keys(EDITOR_STRUCTURE)])) {
    const s: CardStructure = { ...CARD_STRUCTURES[slug], ...EDITOR_STRUCTURE[slug] };
    const palette = base.platforms[slug];
    if (!palette) continue;
    platforms[slug] = {
      ...palette,
      colors: { ...palette.colors, ...fontColors(s) },
      layers: { ...palette.layers, ...layersOf(s) },
    };
  }
  // Cards with no look so far (no measured palette, draft cards, platform cards without a hand card): the card as drawn.
  const formats: Record<string, FormatThemeDescriptor> = { ...base.formats, ...PLATFORM_FORMATS };
  for (const [slug, f] of Object.entries(CARD_FALLBACKS)) {
    platforms[slug] ??= platform(f.card, { ...f.structure, ...PLATFORM_HARDWARE[slug] });
    for (const key of f.formats) formats[key] ??= { platform: slug };
  }
  // Every look (editor, platform, device) carries its card's logos, by slug (generated from the cards).
  for (const [slug, logos] of Object.entries(CARD_LOGOS)) {
    const p = platforms[slug];
    if (p) platforms[slug] = { ...p, layers: { ...p.layers, logos } };
  }
  // Canvas and list keys of the cards (generated: `numBg`, `listSel`, `listSelText`).
  for (const [slug, k] of Object.entries(CARD_KEYS)) {
    const p = platforms[slug];
    if (!p) continue;
    platforms[slug] = {
      ...p,
      layers: {
        ...p.layers,
        ...(k.listSel ? { treatments: [...(p.layers?.treatments ?? []), 'listSel' as const] } : {}),
        cssVars: {
          ...p.layers?.cssVars,
          ...(k.numBg ? { '--ft-num-bg': k.numBg } : {}),
          ...(k.listSel ? { '--ft-list-sel': k.listSel, '--ft-list-sel-text': k.listSelText ?? '#ffffff' } : {}),
        },
      },
    };
  }
  return { formats, platforms };
}
