/**
 * Handheld device looks (owner 2026-12-07): the device cards of
 * thoughts/shared/design/editor-palettes/palettes.json (`cards` array, drawn by index.html, `device` key).
 * The cards are platform cards, not editor palettes, so tools/gen-format-themes.ts
 * (which reads palettes.json) does not emit them; this module is their registry part.
 * Case, lens, dot matrix and buttons: src/styles/device-look.css, keyed on the
 * `data-format-device` attribute that applyTheme sets from `layers.device`.
 */
import type { FormatThemeDescriptor, FormatThemeDevice, FormatThemeLayers, FormatThemeRegistry } from './formatTheme';

/** One card of the mock, with the mock's own key names. */
export interface DeviceCard {
  chrome: string; chromeText: string;
  bg: string; alt: string; beat: string; cur: string; curText: string;
  note: string; ins: string; vol: string; fx: string; num: string; numBeat: string;
  head: string; headText: string;
  /** Fixed hardware palette (mock class `strict`): one chrome colour, no derived shades. */
  strict?: boolean;
  /** Order and instrument list background (mock `sideBg`). */
  sideBg?: string;
}

const FONT = "'Unscii8', monospace";
/**
 * Large text face for every bitmap face without a real hand-made big font (owner 2026-12-08):
 * PT2Big (tools/pt2-font/build_pt2_big_font.py; @font-face in pt23-components.css). The one place that picks it.
 */
export const PT2_BIG_FONT: NonNullable<NonNullable<FormatThemeLayers['font']>['big']> = { family: "'PT2Big', monospace", url: '/fonts/pt2-big.ttf' };
const DEVICE_FONT: NonNullable<FormatThemeLayers['font']> = {
  family: FONT, cellPx: 8, rowPx: 12, url: '/fonts/unscii-8.ttf', big: PT2_BIG_FONT,
};

/** Large text in the look's redrawn face at 2x (src/index.css large-text rule): one font pixel stays one screen pixel. */
export const largeFontVars = (font: NonNullable<FormatThemeLayers['font']>): Record<`--ft-${string}`, string> =>
  (font.big ? { '--ft-font-large': font.big.family, '--ft-font-large-scale': '2' } : {});

export function look(device: FormatThemeDevice, c: DeviceCard): FormatThemeDescriptor {
  return {
    roles: {
      rowBg: c.bg, rowAltBg: c.beat, rowAltBg2: c.beat,
      cursorRowBg: c.cur, cursorRowText: c.curText, cursorBg: c.cur, cursorText: c.curText,
      note: c.note, instrument: c.ins, volume: c.vol, effect: c.fx, effectParam: c.fx,
      rowNumber: c.num, rowNumberBeat: c.numBeat,
      channelHeaderBg: c.head, channelHeaderText: c.headText,
    },
    chrome: { panel: c.chrome, text: c.chromeText },
    colors: {
      // The case is one colour: bars sit on it with no fill of their own.
      bg: c.chrome, bgSecondary: c.chrome,
      ...(c.strict ? { bgTertiary: c.chrome, bgHover: c.chrome, bgActive: c.chrome, border: c.chromeText, borderLight: c.chromeText, textMuted: c.chromeText } : {}),
      // The cursor colour belongs to the screen; on the case, accents take the print colour.
      accent: c.chromeText, accentSecondary: c.chromeText, accentHighlight: c.chromeText, textInverse: c.chrome,
      trackerRowOdd: c.alt, cellEmpty: c.num, trackerCenterLine: c.cur,
      fontFamily: FONT,
    },
    layers: {
      device,
      treatments: [...(c.strict ? ['strict' as const] : []), 'lcdGhost', 'dotMatrix', ...(c.sideBg ? ['sideList' as const] : [])],
      font: DEVICE_FONT,
      cssVars: { ...largeFontVars(DEVICE_FONT), '--ft-scope-trace': c.note, ...(c.sideBg ? { '--ft-side-bg': c.sideBg } : {}) }, // channel scopes: trace in the pattern's note colour (TrackScopesStrip)
    },
  };
}

export const DEVICE_LOOKS: FormatThemeRegistry = {
  // Only formats the app can load. Game Boy Pocket shares the Game Boy card (app-theme-requirements.md).
  formats: {
    gbs: { platform: 'game-boy' },
    'fur.chip6': { platform: 'game-boy' }, // FurnaceDispatchPlatform.GB: a Game Boy .fur, keyed by chip like Neo Geo
  },
  platforms: {
    'game-boy': look('dmg', {
      strict: true, chrome: '#c4c4bc', chromeText: '#8b1d5a', sideBg: '#8bac0f',
      bg: '#9bbc0f', alt: '#9bbc0f', beat: '#8bac0f', cur: '#0f380f', curText: '#9bbc0f',
      note: '#0f380f', ins: '#306230', vol: '#306230', fx: '#0f380f', num: '#306230', numBeat: '#0f380f',
      head: '#306230', headText: '#9bbc0f',
    }),
    // Reached by Furnace chip keys of the generated card map (CARD_FALLBACKS formats, formatTheme furChipThemeKeys):
    // Game Boy Color fur.chip6.cgb, WonderSwan fur.chip43, Lynx fur.chip60, Game Boy Advance fur.chip104 / 105, Pokemon Mini fur.chip45.
    'game-boy-color': look('cgb', {
      chrome: '#6e5aa6', chromeText: '#f2eefc', sideBg: '#22252d',
      bg: '#1a1c22', alt: '#1a1c22', beat: '#272b35', cur: '#5a6cc0', curText: '#f4f6ea',
      note: '#e2e6d4', ins: '#7fb8e0', vol: '#84c8a0', fx: '#e09080', num: '#737a86', numBeat: '#e2e6d4',
      head: '#3c4a86', headText: '#eef0e2',
    }),
    wonderswan: look('wsw', {
      chrome: '#e6e8ea', chromeText: '#2a4f9c',
      bg: '#171c1a', alt: '#1d2321', beat: '#272f2c', cur: '#2a4f9c', curText: '#ffffff',
      note: '#d6dccf', ins: '#8cb0e8', vol: '#9aa89e', fx: '#b8c8a0', num: '#5c6a62', numBeat: '#8cb0e8',
      head: '#2a4f9c', headText: '#ffffff',
    }),
    lynx: look('lynx', {
      chrome: '#1a1a1a', chromeText: '#f07820',
      bg: '#0e0e10', alt: '#141416', beat: '#1d1d21', cur: '#e8601a', curText: '#ffffff',
      note: '#eeeeee', ins: '#f0a030', vol: '#6a9ad0', fx: '#e8601a', num: '#5a5a60', numBeat: '#f0a030',
      head: '#2a2a2e', headText: '#f07820',
    }),
    'game-boy-advance': look('gba', {
      chrome: '#4b3f9e', chromeText: '#e8e8f2',
      bg: '#14122a', alt: '#1a1836', beat: '#242046', cur: '#6a5ad0', curText: '#ffffff',
      note: '#e4e2f6', ins: '#b0a4f0', vol: '#8090c8', fx: '#d070b8', num: '#5e5a90', numBeat: '#b0a4f0',
      head: '#4b3f9e', headText: '#ffffff',
    }),
    'pokemon-mini': look('pkm', {
      chrome: '#6a4c9c', chromeText: '#e8e0f4',
      bg: '#161420', alt: '#1c1a28', beat: '#262334', cur: '#a8b890', curText: '#161420',
      note: '#c8d4b4', ins: '#b49ce0', vol: '#8c9c7c', fx: '#d4c8ec', num: '#5c5674', numBeat: '#b49ce0',
      head: '#3a2c58', headText: '#e8e0f4',
    }),
  },
};
