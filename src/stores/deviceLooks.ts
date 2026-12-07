/**
 * Handheld device looks (owner 2026-12-07): the device cards of
 * thoughts/shared/design/editor-palettes/index.html (inline `T` array, `device` key).
 * The cards are platform cards, not editor palettes, so tools/gen-format-themes.ts
 * (which reads palettes.json) does not emit them; this module is their registry part.
 * Case, lens, dot matrix and buttons: src/styles/device-look.css, keyed on the
 * `data-format-device` attribute that applyTheme sets from `layers.device`.
 */
import type { FormatThemeDescriptor, FormatThemeDevice, FormatThemeRegistry } from './formatTheme';

/** One card of the mock, with the mock's own key names. */
interface DeviceCard {
  chrome: string; chromeText: string;
  bg: string; alt: string; beat: string; cur: string; curText: string;
  note: string; ins: string; vol: string; fx: string; num: string; numBeat: string;
  head: string; headText: string;
  /** Fixed hardware palette (mock class `strict`): one chrome colour, no derived shades. */
  strict?: boolean;
}

const FONT = "'Unscii8', monospace";

function look(device: FormatThemeDevice, c: DeviceCard): FormatThemeDescriptor {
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
      treatments: c.strict ? ['strict', 'lcdGhost', 'dotMatrix'] : ['lcdGhost', 'dotMatrix'],
      font: { family: FONT, cellPx: 8, rowPx: 12, url: '/fonts/unscii-8.ttf' },
    },
  };
}

export const DEVICE_LOOKS: FormatThemeRegistry = {
  // Only formats the app can load. Game Boy Pocket shares the Game Boy card (app-theme-requirements.md).
  formats: {
    gbs: { platform: 'game-boy' },
  },
  platforms: {
    'game-boy': look('dmg', {
      strict: true, chrome: '#c4c4bc', chromeText: '#8b1d5a',
      bg: '#9bbc0f', alt: '#9bbc0f', beat: '#8bac0f', cur: '#0f380f', curText: '#9bbc0f',
      note: '#0f380f', ins: '#306230', vol: '#306230', fx: '#0f380f', num: '#306230', numBeat: '#0f380f',
      head: '#306230', headText: '#9bbc0f',
    }),
  },
};
