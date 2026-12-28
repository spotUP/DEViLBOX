/**
 * SILVER-LIGHT-GAPS (owner 2026-12-28, Silver 303 Night Colour): "in the synthbrowser the synths have transparent bg not
 * colored and in the editors the bgs of the synth panels looks mostly black". Cards and editors showed the room's pool of
 * light, which falls to nothing below the top of the window, and cards were lit by the selected instrument's lamp.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import cardsSource from '@components/instruments/shared/CategorizedSynthSelector.tsx?raw';
import { contrastRatio } from '@components/ui/controlColor';
import { COLOUR_CATEGORIES, panelCategoryColors } from '@stores/instrumentCategoryColors';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { lightRig, NIGHT_PLATE_POOL, NIGHT_POOL, NIGHT_UNLIT, PLATE_FLOOR, POOL_PEAK } from '../hardwareLight';
import { applySilverLook, silverTheme, startSilverLook } from '../silverAppLook';
import type { SilverLight } from '../mobileMockFlag';

const sheet = (light: SilverLight): string => {
  applySilverLook(light);
  return [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes('html[data-silver-look]'))?.textContent ?? '';
};
const lampRule = (css: string, category: string): string | undefined => css.split('\n').find((line) => line.includes(`[data-lamp=${category}]`));
/** How the browser lays the lamp's wash on a surface: a mix of the sRGB values. */
const lit = (surface: string, washRgb: string, alpha: number): string =>
  `#${washRgb.split(' ').map((v, i) => Math.round(Number(v) * alpha + parseInt(surface.slice(1 + i * 2, 3 + i * 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
const night = silverTheme('night');
const panel = panelCategoryColors(night);
const metals = [night.colors.bg, night.colors.bgSecondary, night.colors.bgTertiary];

beforeAll(() => {
  startSilverLook('colour');
  useInstrumentStore.setState({ instruments: [{ id: 3, name: 'Acid bass', synthType: 'TB303' } as InstrumentConfig], currentInstrumentId: 3 });
});
afterEach(() => useSettingsStore.setState({ instrumentColors: false, instrumentColorMode: 'category' }));

describe('plates in the lamp of Silver 303 Night Colour', () => {
  it('puts synth editors and synth browser cards in the beam; it never falls to black', () => {
    useSettingsStore.setState({ instrumentColors: true });
    const css = sheet('colour');
    const plates = css.split('\n').find((line) => line.includes(`{--silver-pool:${NIGHT_PLATE_POOL}`)) ?? '';
    for (const plate of ['.synth-editor-container', '.synth-controls-flow', '.tb303-knob-panel', '.db303-editor', '[data-synth-card][data-lamp]']) expect(plates).toContain(plate);
    expect(plates).toContain('--silver-unlit:none');
    // The metal of every surface reads the light it stands in.
    expect(css).toContain('background-image:var(--silver-pool),var(--silver-unlit),');
    const strengths = [...NIGHT_PLATE_POOL.matchAll(/--hwl-wash-rgb\)\/([\d.]+)\)/g)].map((match) => Number(match[1]));
    expect(strengths).toEqual([POOL_PEAK, PLATE_FLOOR]);
    expect(PLATE_FLOOR).toBeGreaterThanOrEqual(0.15);
    expect(PLATE_FLOOR).toBeLessThanOrEqual(POOL_PEAK);
  });

  it('lights each card in the colour of its own synth, whatever instrument is selected', () => {
    useSettingsStore.setState({ instrumentColors: true });
    const css = sheet('colour');
    const seen = new Set(COLOUR_CATEGORIES.map((category) => {
      const washRgb = lightRig(panel[category][0])['--hwl-wash-rgb'];
      expect(lampRule(css, category)).toContain(`--hwl-wash-rgb:${washRgb};`);
      return washRgb;
    }));
    expect(seen.size).toBe(COLOUR_CATEGORIES.length);
    expect(cardsSource.split('data-lamp={synthTypeCategory(synth.type)}').length).toBe(cardsSource.split('data-synth-card=').length);
  });

  it('is neutral while Instrument Colors is off: no card has a lamp of its own and its edge takes the neutral lamp', () => {
    useSettingsStore.setState({ instrumentColors: false });
    const css = sheet('colour');
    expect(css).not.toContain('[data-lamp=');
    expect(css).toContain(`--hwl-wash-rgb:${lightRig(null)['--hwl-wash-rgb']};`);
    expect(css).toMatch(/\[data-synth-card\]\[data-lamp\]\{box-shadow:inset 0 1px 0 color-mix\(in srgb, var\(--hwl-key\)[^}]*!important\}/);
  });

  it('follows Instrument Colors at once while the look is on', () => {
    useSettingsStore.setState({ instrumentColors: false });
    sheet('colour');
    useSettingsStore.setState({ instrumentColors: true });
    expect(document.head.innerHTML).toContain('[data-lamp=bass]');
  });

  it('leaves Day and Night alone', () => {
    useSettingsStore.setState({ instrumentColors: true });
    for (const light of ['day', 'night'] as const) expect(sheet(light), light).not.toMatch(/data-lamp|--silver-unlit:none/);
    expect(sheet('night')).toContain(`--silver-pool:${NIGHT_POOL};--silver-unlit:${NIGHT_UNLIT}`);
    expect(sheet('day')).not.toContain('--silver-pool');
  });

  it('print on a lit plate reads at 4.5:1 or more, at the brightest spot of the beam, for every lamp', () => {
    let lowest = { ratio: 99, what: '' };
    for (const category of COLOUR_CATEGORIES) {
      const color = panel[category][0];
      const rig = lightRig(color);
      const theme = silverTheme('colour', color);
      const { text, textSecondary, textMuted, accent, accentSecondary, accentHighlight, warning, error, success } = theme.colors;
      // The synth's name: its own category on a card, any category in an editor lit by the instrument's lamp.
      const names = COLOUR_CATEGORIES.map((name) => [`name ${name}`, panelCategoryColors(theme)[name][0]] as const);
      const prints = [...Object.entries({ text, textSecondary, textMuted, accent, accentSecondary, accentHighlight, warning, error, success }), ...names];
      for (const metal of metals) for (const [what, print] of prints) {
        const ratio = contrastRatio(print, lit(metal, rig['--hwl-wash-rgb'], POOL_PEAK));
        if (ratio < lowest.ratio) lowest = { ratio, what: `${what} ${print} on ${metal} lit by ${category}` };
      }
    }
    if (process.env.SILVER_CONTRAST_REPORT) console.log('LOWEST', lowest);
    expect(lowest.ratio, lowest.what).toBeGreaterThanOrEqual(4.5);
  });
});
