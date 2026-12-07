/**
 * Structural part of the design cards (owner 2026-12-07): fonts, button faces and bevels,
 * list colours, label colours and glyph treatments of the cards in
 * thoughts/shared/design/editor-palettes/index.html (inline `T` array).
 *
 * Two kinds of card live here:
 *  - platform cards (Famicom, Commodore 64, Atari ST ...): not in palettes.json, so
 *    tools/gen-format-themes.ts does not emit them. They reuse the device card builder.
 *  - editor cards: colours come from the generated registry; this module only adds the
 *    layers (font, treatments, CSS variables) the generator does not carry.
 *
 * CSS: src/styles/card-look.css, keyed on `data-format-treatments`. ProTracker 2.3 is not
 * here (src/stores/pt23Look.ts). Black is `#1c1c1c` on cards that are not `rawBlack` in the
 * mock, as the mock draws them.
 */
import { CARD_FALLBACKS, CARD_KEYS, CARD_LOGOS, CARD_STRUCTURES } from '@generated/formatThemePalettes';
import { look, type DeviceCard } from './deviceLooks';
import type { FormatThemeDescriptor, FormatThemeLayers, FormatThemeRegistry, FormatThemeTreatment } from './formatTheme';

type CardFont = 'pt' | 'ps2p' | 'pet' | 'atari8' | 'atarist' | 'zx' | 'msx' | 'nec' | 'vga' | 'topaz' | 'unscii' | 'x68k' | 'pc98' | 'towns' | 'mono';
type Pair = readonly [light: string, dark: string];

/** The mock's structural keys of one card (mock names; `dkin` is `darkInput`). */
export interface CardStructure {
  font?: CardFont;
  bevel?: Pair; btnBevel?: Pair;
  btnBg?: string; btnBorder?: string; btnText?: string;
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
 * `nec` stands in for the X68000 card too: its own font (x68k-cgrom8.ttf) has no licence.
 */
const FONTS: Record<Exclude<CardFont, 'mono'>, LayerFont> = {
  pt: { family: "'PT2', monospace", cellPx: 8, rowPx: 12, url: '/fonts/pt2.ttf' }, // @font-face in pt23-look.css
  ps2p: { family: "'PressStart2P', monospace", cellPx: 8, rowPx: 12, url: '/fonts/pressstart2p.ttf' },
  pet: { family: "'X16Petscii', monospace", cellPx: 8, rowPx: 12, uppercase: true, url: '/fonts/x16-petscii.ttf' },
  atari8: { family: "'Atari8', monospace", cellPx: 8, rowPx: 12, url: '/fonts/atari8.ttf' },
  atarist: { family: "'AtariST', monospace", cellPx: 16, rowPx: 16, url: '/fonts/atarist.ttf' },
  zx: { family: "'ZXSpectrum', monospace", cellPx: 16, rowPx: 16, url: '/fonts/zxspectrum.ttf' },
  msx: { family: "'MSX1', monospace", cellPx: 8, rowPx: 12, url: '/fonts/msx.woff2' },
  nec: { family: "'NecApc3', monospace", cellPx: 8, rowPx: 12, url: '/fonts/nec-apc3.ttf' },
  vga: { family: "'IbmVga8x16', monospace", cellPx: 16, rowPx: 16, url: '/fonts/ibm-vga-8x16.ttf' },
  topaz: { family: "'TopazUnicode', monospace", cellPx: 16, rowPx: 16, url: '/fonts/topaz-unicode-ks13.ttf' },
  unscii: { family: "'Unscii8', monospace", cellPx: 8, rowPx: 12, url: '/fonts/unscii-8.ttf' },
  // shortcut: the X68000, PC-98 and FM Towns cards have no font file in public/fonts, `nec` stands in; give each its own entry when a licensed file lands.
  get x68k() { return this.nec; },
  get pc98() { return this.nec; },
  get towns() { return this.nec; },
};

/** The card's face as theme colours: the mock's default face is no bitmap font, it only names the families. */
const fontColors = (s: CardStructure) => (s.font === 'mono' ? { fontFamily: MONO, monoFontFamily: MONO } : s.font ? { fontFamily: FONTS[s.font].family } : {});

/** Card structure to theme layers: one treatment per CSS rule group in card-look.css. */
function layersOf(s: CardStructure): FormatThemeLayers {
  const treatments: FormatThemeTreatment[] = [];
  const cssVars: Record<`--ft-${string}`, string> = {};
  const font = s.font && s.font !== 'mono' ? FONTS[s.font] : undefined;
  if (font) {
    treatments.push('pixelFont');
    cssVars['--ft-font-px'] = `${font.cellPx}px`;
    cssVars['--ft-font-row'] = `${font.rowPx ?? font.cellPx}px`;
    if (font.uppercase) cssVars['--ft-case'] = 'uppercase';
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
  }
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
  const base = look('dmg', c); // the device is dropped below: only roles, chrome and colours are reused
  const layers = layersOf(s);
  // `strict` (fixed hardware palette): the colours come from look(); the treatment names it for the CSS.
  if (c.strict) layers.treatments = ['strict', ...(layers.treatments ?? [])];
  return {
    ...base,
    forced: true,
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

const PLATFORM_CARDS: Record<string, FormatThemeDescriptor> = {
  'famicom': platform({ chrome: '#e9e1cb', chromeText: '#7b1a1f', bg: '#1c1514', alt: '#241a18', beat: '#2e1f1c', cur: '#9c1b22', curText: '#f5ecd4', note: '#f0e6cc', ins: '#d4a84a', vol: '#c86a5a', fx: '#e2c27a', num: '#8c6f62', numBeat: '#d4a84a', head: '#9c1b22', headText: '#f0e6cc' }, { font: 'ps2p' }),
  'super-famicom': platform({ chrome: '#c9c9cf', chromeText: '#3f3a52', bg: '#18171d', alt: '#1e1d25', beat: '#27252f', cur: '#d8283a', curText: '#ffffff', note: '#e4e4ea', ins: '#f2c12e', vol: '#2f7fd6', fx: '#33a852', num: '#6d6a80', numBeat: '#9b96b5', head: '#3f3a52', headText: '#e4e4ea' }, { font: 'ps2p' }),
  'mega-drive': platform({ chrome: '#111111', chromeText: '#ffcc00', bg: '#0c0c10', alt: '#15151b', beat: '#22222c', cur: '#e60012', curText: '#ffffff', note: '#ffffff', ins: '#ffcc00', vol: '#4fb3ff', fx: '#ff4d5e', num: '#8a8a96', numBeat: '#ffcc00', head: '#e60012', headText: '#ffffff' }, HARDWARE.megaDrive),
  // No loadable format maps to Neo Geo or Atari 2600 yet; the looks are registered so a format key can point at them.
  'neo-geo': platform({ chrome: '#26262b', chromeText: '#e2b43a', bg: '#1e1f27', alt: '#25262f', beat: '#2e2f3a', cur: '#d4262c', curText: '#ffffff', note: '#ececec', ins: '#e2b43a', vol: '#3a82d8', fx: '#3aa85c', num: '#7c7c8a', numBeat: '#e2b43a', head: '#2e2f3a', headText: '#e2b43a' }, HARDWARE.neoGeo),
  'atari-2600': platform({ chrome: '#2a1c12', chromeText: '#d9a766', bg: '#120e0b', alt: '#19130f', beat: '#241b14', cur: '#a8602a', curText: '#fff2dc', note: '#eadcc6', ins: '#d9a766', vol: '#9aa0a6', fx: '#cf7a3a', num: '#6a5a4a', numBeat: '#d9a766', head: '#3a2616', headText: '#e6c08a' }, HARDWARE.vcs),
  'pc-engine': platform({ chrome: '#f2f2ef', chromeText: '#e2461d', bg: '#17181a', alt: '#1d1f22', beat: '#25282c', cur: '#e2461d', curText: '#ffffff', note: '#f2f2ef', ins: '#f39a3d', vol: '#8fa3b8', fx: '#f07450', num: '#3a3d42', numBeat: '#e2461d', head: '#3a3d42', headText: '#f2f2ef' }, { font: 'ps2p' }),
  'commodore-64': platform({ chrome: '#6c5eb5', chromeText: '#ffffff', bg: '#352879', alt: '#352879', beat: '#6c5eb5', cur: '#ffffff', curText: '#352879', note: '#ffffff', ins: '#b8c76f', vol: '#70a4b2', fx: '#9ad284', num: '#959595', numBeat: '#ffffff', head: '#6c5eb5', headText: '#ffffff' }, { font: 'pet' }),
  'atari-8-bit': platform({ chrome: '#494949', chromeText: '#9d9d9d', bg: '#1c1c1c', alt: '#1c1c1c', beat: '#494949', cur: '#945b18', curText: '#cc9350', note: '#9d9d9d', ins: '#cc9350', vol: '#9d9d9d', fx: '#9d9d9d', num: '#494949', numBeat: '#cc9350', head: '#494949', headText: '#9d9d9d' }, { font: 'atari8' }),
  'atari-st': platform({ chrome: '#496d92', chromeText: '#1c1c1c', bg: '#1c1c1c', alt: '#1c1c1c', beat: '#49496d', cur: '#dbdbff', curText: '#1c1c1c', note: '#ffffff', ins: '#6d9292', vol: '#6d9292', fx: '#dbdbff', num: '#6d9292', numBeat: '#dbdbff', head: '#496d92', headText: '#ffffff' }, { font: 'atarist' }),
  'zx-spectrum': platform({ chrome: '#000000', chromeText: '#d7d7d7', bg: '#000000', alt: '#000000', beat: '#000000', cur: '#d70000', curText: '#ffffff', note: '#d7d7d7', ins: '#d7d700', vol: '#00d7d7', fx: '#00d700', num: '#0000ff', numBeat: '#ffff00', head: '#0000d7', headText: '#ffffff' }, HARDWARE.zx),
  'msx': platform({ chrome: '#244992', chromeText: '#ffffff', bg: '#000024', alt: '#000024', beat: '#000049', cur: '#006d24', curText: '#ffffff', note: '#49dbff', ins: '#ffffff', vol: '#ffffff', fx: '#ffdb49', num: '#b6b6db', numBeat: '#dbdbff', head: '#244992', headText: '#ffffff' }, { font: 'msx', btnBg: '#496ddb', btnBorder: '#496d92', btnText: '#ffffff', scope: '#24ff49', sideBg: '#000024', sideText: '#b6b6db' }),
  'x68000': platform({ chrome: '#18183b', chromeText: '#8787ff', bg: '#000000', alt: '#000000', beat: '#101032', cur: '#a5a5ff', curText: '#000000', note: '#8787ff', ins: '#d2d2d2', vol: '#5353ad', fx: '#b2b2ba', num: '#5353ad', numBeat: '#8383fb', head: '#18183b', headText: '#8787ff' }, { font: 'nec', bevel: ['#292964','#0d0d21'], echo: true, scope: '#8787ff', sideBg: '#000000' }),
  'pc-98': platform({ chrome: '#d6d0bc', chromeText: '#a02424', bg: '#0c1410', alt: '#111a15', beat: '#19261f', cur: '#00c8c8', curText: '#1c1c1c', note: '#e0e0e0', ins: '#00e0e0', vol: '#e0e000', fx: '#e04040', num: '#4a6a58', numBeat: '#00e0e0', head: '#3a3a34', headText: '#e8e2cc' }, { font: 'nec' }),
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

/** Structure of the editor cards, keyed by the generated registry's platform slug. */
const EDITOR_STRUCTURE: Record<string, CardStructure> = {
  'ultimate-soundtracker': { darkInput: true, sideBg: '#553311' },
  'noisetracker': { darkInput: true, scope: '#37c555' },
  'octamed': { btnBg: '#9a9ca8', btnBorder: '#1c1c1c', darkInput: true },
  'oktalyzer': { font: 'topaz', flat: true },
  'future-composer': { font: 'topaz' },
  'fred-editor': { font: 'topaz', btnBg: '#babba9', btnBorder: '#1c1c1c', sideBg: '#1c1c1c', sideText: '#bcbcb8' },
  'sonic-arranger': { labelText: '#6cbcd4', panelBevel: ['#040404','#c4ccec'] },
  'music-assembler': { panelBevel: ['#d070f0','#7030a0'], panelGap: '#306080' },
  'multimedia-sound': { panelBevel: ['#fcfcfc','#000000'] },
  'tfmx-editor': { btnBg: '#a8a8a8', btnBorder: '#242424' },
  'fasttracker-2': { btnBg: '#828286', btnBorder: '#3c3c3c', btnText: '#000000', btnBevel: ['#cbcbd3','#3c3c3c'], labelText: '#dfdfe3', scope: '#7d92aa' },
  'impulse-tracker-2': { font: 'vga', sideBg: '#000000' },
  'openmpt': { inBevel: true },
  'furnace': { font: 'vga', btnBg: '#163757', btnBorder: '#393941', scope: '#f2f2ff', sideBg: '#040404' },
  'goattracker-2': { font: 'pet' },
  'sid-factory-ii': { font: 'pet', btnBg: '#000000', btnBorder: '#404040', scope: '#ffffff', sideBg: '#404040' },
  'hivelytracker': { btnBg: '#446688', btnBorder: '#113355', scope: '#aaccee', sideBg: '#000000' },
  'klystrack': { btnBg: '#90a7a0', btnBorder: '#000000', sideBg: '#000000' },
  'vortex-tracker-ii': { font: 'zx', sideBg: '#fefffa' },
  'scream-tracker-3': { textShadow: true, labelText: '#f9dc8c', sideBg: '#001000', sideText: '#1f9c26' },
  'scream-tracker-2': { font: 'vga', labelText: '#00a8a8', sideBg: '#1c1c1c', sideText: '#00a8a8' },
  'soundtracker-pro-ii': { font: 'topaz' },
  'renoise': { btnBg: '#5b5b5b', btnBorder: '#1a1a1a', labelText: '#999999', sideBg: '#464646', sideText: '#ffffff' },
  'deflemask': { font: 'vga', btnBg: '#393939', btnBorder: '#181818', btnText: '#e0e0e0', labelText: '#e0e0e0', scope: '#708882', sideBg: '#090909', sideText: '#e1e1e1' },
  'psycle': { btnBg: '#555555', btnBorder: '#292929', labelText: '#cdcdcd', sideBg: '#444444', sideText: '#18bde7' },
  'madtracker-2': { font: 'vga' },
  'cheesecutter': { font: 'pet', labelText: '#588d43', sideBg: '#000000', sideText: '#9ad284' },
  'digibooster': { font: 'topaz' },
  'soundmon': { font: 'topaz' },
  'art-of-noise': { font: 'topaz' },
  'graoumf-tracker': { btnBg: '#a0a0b0', btnBorder: '#808090', scope: '#008000', sideBg: '#000000', sideText: '#8080ff' },
  'game-music-creator': { font: 'topaz' },
  'face-the-music': { font: 'topaz' },
  'sawteeth': { font: 'topaz', btnBg: '#163757', btnBorder: '#393941', flat: true, scope: '#f2f2ff', sideBg: '#a8a8a8', sideText: '#000000' },
  'velvet-studio': { btnBg: '#756d6d' },
  'tcb-tracker': { btnBg: '#804040' },
  'digital-tracker': { btnBg: '#717179', btnBorder: '#414149', btnText: '#c3c3c3', btnBevel: ['#a2a2aa','#414149'], labelText: '#92929a', scope: '#618282', sideBg: '#143030', sideText: '#618282' },
  'music-maker-dire-cracks': { font: 'topaz' },
  'jaytrax': { font: 'vga', btnBg: '#e3e3e3', btnBorder: '#a0a0a0', btnText: '#1c1c1c', labelText: '#1c1c1c', sideBg: '#ffffff', sideText: '#1c1c1c' },
  'monotone': { font: 'vga', flat: true, labelText: '#AAAAAA', sideBg: '#000000', sideText: '#00AA00' },
  'stonetracker': { font: 'topaz' },
  'tfm-music-maker': { btnBg: '#2c2c2c', btnBorder: '#383838', flat: true, labelText: '#a0a0a0', scope: '#f59e0b', sideBg: '#222222', sideText: '#a0a0a0' },
  'nerdtracker-ii': { font: 'vga', flat: true, sideBg: '#01047b', sideText: '#dae4fe' },
  'berotracker': { btnBg: '#d4d0c8' },
  'composer-669': { font: 'vga', labelText: '#007d75' },
  'multitracker': { font: 'vga', labelText: '#55aaff', sideBg: '#000055', sideText: '#00aaff' },
  'farandole-composer': { font: 'vga', labelText: '#00b2ff', sideBg: '#281059', sideText: '#3996df' },
  'polytracker': { btnBg: '#c2c2c2', btnBorder: '#515151', btnText: '#1c1c1c', labelText: '#820000', scope: '#c24141', sideBg: '#1c1c1c', sideText: '#ffffff' },
  'ultra-tracker': { font: 'vga', btnBg: '#0000aa', btnBorder: '#aa0000', btnText: '#ffffff', labelText: '#ffff55', sideBg: '#1c1c1c', sideText: '#55ffff' },
  'imago-orpheus': { btnBg: '#2c5d7d', btnBorder: '#24384d', btnText: '#cfd7df', labelText: '#24384d', sideBg: '#2c5d7d', sideText: '#cfd7df' },
  'digitrakker': { btnBg: '#305579', btnBorder: '#183051', btnText: '#cbcbcb', btnBevel: ['#557dbe','#183051'], labelText: '#f7cb00', sideBg: '#305579', sideText: '#cbcbcb' },
  'disorder-tracker-2': { font: 'vga', btnBg: '#0000c3', btnBorder: '#4151ff', btnText: '#ffffff', labelText: '#00c3c3', sideBg: '#000051', sideText: '#a2a2a2' },
  'fm-tracker': { font: 'vga', labelText: '#ff0000', sideBg: '#1c1c1c', sideText: '#7d7d7d' },
  'sound-master': { font: 'topaz' },
  'medley-sound': { font: 'topaz' },
  'buzzic': { btnBg: '#d4d0c8', btnBorder: '#404040' },
};

/** The registry with the platform cards added and the editor cards' structure laid over their palettes. */
export function withCardLooks(base: FormatThemeRegistry): FormatThemeRegistry {
  const platforms: Record<string, FormatThemeDescriptor> = { ...base.platforms, ...PLATFORM_CARDS };
  // Generated keys (chrome frame, grid, grad) under the hand keys of the same card.
  for (const slug of new Set([...Object.keys(CARD_STRUCTURES), ...Object.keys(EDITOR_STRUCTURE)])) {
    const s: CardStructure = { ...CARD_STRUCTURES[slug], ...EDITOR_STRUCTURE[slug] };
    const palette = base.platforms[slug];
    if (!palette) continue;
    platforms[slug] = {
      ...palette,
      forced: true, // the look wins over "keep my theme" (owner 2026-12-07)
      colors: { ...palette.colors, ...fontColors(s) },
      layers: { ...palette.layers, ...layersOf(s) },
    };
  }
  // Cards with no look so far (no measured palette, draft cards, platform cards without a hand card): the card as drawn.
  const formats: Record<string, FormatThemeDescriptor> = { ...base.formats, ...PLATFORM_FORMATS };
  for (const [slug, f] of Object.entries(CARD_FALLBACKS)) {
    platforms[slug] ??= platform(f.card, f.structure);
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
