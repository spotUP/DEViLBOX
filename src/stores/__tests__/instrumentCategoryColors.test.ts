/**
 * Every theme gets its own instrument category colours, and none of them may clash with that theme: each reads
 * on the pattern rows (WCAG contrast) and keeps a distance from the cursor row, the caret, the selection and the
 * normal note text. Walks the user themes and every format theme of both registries.
 */
import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { silverTheme } from '@/components/mobile-mock/silverAppLook';
import { hardcoreThemes, modernTheme, themes, type Theme } from '../useThemeStore';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme, themeInMode } from '../formatTheme';
import {
  COLOUR_CATEGORIES, CONTRAST_FLOOR, MIN_AVOID_DISTANCE, MIN_TEXT_DISTANCE,
  colourDistance, fitColorToTheme, instrumentCategory, instrumentColor, linearToLab, paletteColor, parse, synthTypeColor, themeCategoryColors, themeSurfaces, washOn,
} from '../instrumentCategoryColors';

function everyTheme(): Map<string, Theme> {
  const all = new Map<string, Theme>();
  for (const t of [...themes, ...hardcoreThemes]) all.set(`user:${t.id}`, t);
  for (const [name, registry] of [['format', formatThemeRegistry], ['pt23', pt23LookRegistry()]] as const) {
    for (const key of Object.keys(registry.formats)) {
      for (const base of [modernTheme, ...hardcoreThemes]) {
        all.set(`${name}:${key}:${base.id}`, resolveTheme(base, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, registry));
      }
    }
  }
  for (const light of ['day', 'night'] as const) all.set(`silver:${light}`, silverTheme(light));
  return all;
}

/** Problems of one colour pair in one theme, as text (empty = no clash). */
function clashes(label: string, [text, digits]: [string, string], theme: Theme): string[] {
  const c = theme.colors;
  const out: string[] = [];
  const rows = themeSurfaces(theme).rows;
  expect(rows).toContain(c.trackerRowEven);
  expect(rows).toContain(c.trackerRowOdd);
  for (const row of rows) {
    for (const [what, hex] of [['text', text], ['digits', digits]] as const) {
      const ratio = contrastRatio(hex, row);
      if (ratio < CONTRAST_FLOOR) out.push(`${label} ${what} ${hex} on row ${row}: contrast ${ratio.toFixed(2)}`);
    }
  }
  for (const [what, other] of [['cursor row', c.trackerRowCurrent], ['caret', c.trackerCursorBg ?? c.accent], ['selection', washOn(c.accentGlow, c.trackerRowEven)]] as const) {
    const d = colourDistance(text, other);
    if (d < MIN_AVOID_DISTANCE) out.push(`${label} ${text} vs ${what} ${other}: distance ${d.toFixed(3)}`);
  }
  const d = colourDistance(text, c.trackerNote ?? c.textSecondary);
  if (d < MIN_TEXT_DISTANCE) out.push(`${label} ${text} vs note text: distance ${d.toFixed(3)}`);
  return out;
}

describe('instrument category colours', () => {
  const all = everyTheme();

  it('walks more than the user themes', () => {
    expect(all.size).toBeGreaterThan(20);
  });

  it('no category colour clashes with its theme, in every theme', () => {
    const problems: string[] = [];
    for (const [id, theme] of all) {
      const set = themeCategoryColors(theme);
      for (const category of COLOUR_CATEGORIES) problems.push(...clashes(`${id} ${category}`, set[category], theme).map((p) => p));
    }
    expect(problems).toEqual([]);
  });

  it('keeps a visible hue on the silver day rows, not near black', () => {
    const set = themeCategoryColors(silverTheme('day'));
    for (const category of COLOUR_CATEGORIES) {
      const [, a, b] = linearToLab(parse(set[category][0]).rgb);
      expect(Math.hypot(a, b), `${category} ${set[category][0]}`).toBeGreaterThan(0.045);
    }
  });

  it('gives synth types their NKS colour, readable on the panels of every theme', () => {
    expect(synthTypeColor('TB303', modernTheme)).not.toBe(synthTypeColor('TR808', modernTheme));
    for (const [id, theme] of all) for (const type of ['TB303', 'TR808', 'Furnace'] as const) {
      const color = synthTypeColor(type, theme);
      for (const panel of [theme.colors.bgSecondary, theme.colors.bgTertiary]) {
        expect(contrastRatio(color, panel), `${id} ${type} ${color} on ${panel}`).toBeGreaterThanOrEqual(CONTRAST_FLOOR);
      }
    }
  });

  it('keeps the categories apart inside the default theme', () => {
    const set = themeCategoryColors(modernTheme);
    for (const a of COLOUR_CATEGORIES) for (const b of COLOUR_CATEGORIES) {
      if (a < b) expect(colourDistance(set[a][0], set[b][0]), `${a} vs ${b}`).toBeGreaterThan(0.03);
    }
  });

  it('an override colour is fitted to the theme too', () => {
    const problems: string[] = [];
    for (const [id, theme] of all) {
      for (const pick of ['#000000', '#ffffff', '#ef4444', '#3b82f6']) {
        problems.push(...clashes(`${id} override ${pick}`, fitColorToTheme(pick, theme), theme).filter((p) => p.includes('contrast')));
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('resolves override, then manual type, then classifier, then NKS type', () => {
    const synth = { synthType: 'Sampler' } as Parameters<typeof instrumentCategory>[0];
    expect(instrumentCategory({ ...synth, manualInstrumentType: 'kick' }, 'bass')).toBe('kick');
    expect(instrumentCategory(synth, 'bass')).toBe('bass');
    expect(instrumentCategory(synth, 'unknown')).toBe(instrumentCategory(synth));
    expect(instrumentColor({ ...synth, manualInstrumentType: 'kick' }, modernTheme)).toEqual(themeCategoryColors(modernTheme).kick);
    expect(instrumentColor({ ...synth, color: '#3b82f6', manualInstrumentType: 'kick' }, modernTheme)).toEqual(fitColorToTheme('#3b82f6', modernTheme));
  });

  it('gives untyped and generic synth instruments a hue by instrument number', () => {
    const insts = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, synthType: 'HivelySynth' }) as Parameters<typeof instrumentColor>[0]);
    const texts = insts.map((inst) => instrumentColor(inst, modernTheme, 'synthesizer')[0]);
    expect(new Set(texts).size).toBe(12);
    // A user-picked 'synthesizer' type is evidence: it keeps the synth colour
    expect(instrumentColor({ ...insts[0], manualInstrumentType: 'synthesizer' }, modernTheme)).toEqual(themeCategoryColors(modernTheme).synth);
  });

  it('palette modes colour by instrument number, wrapping past 31 and skipping entry 0', () => {
    expect(paletteColor('c64', 1)).toBe('#666666');
    expect(paletteColor('c64', 31)).toBe('#aa55aa');
    expect(paletteColor('c64', 32)).toBe(paletteColor('c64', 1));
    expect(paletteColor('nanner', 62)).toBe(paletteColor('nanner', 31));
    expect(paletteColor('fantasy', 0)).toBe('#eeeedd');
    const inst = { id: 5, synthType: 'Sampler', manualInstrumentType: 'kick' } as Parameters<typeof instrumentColor>[0];
    expect(instrumentColor(inst, modernTheme, undefined, 'fantasy')).toEqual(instrumentColor({ ...inst, id: 36 }, modernTheme, undefined, 'fantasy'));
    expect(instrumentColor(inst, modernTheme, undefined, 'fantasy')).not.toEqual(instrumentColor(inst, modernTheme, undefined, 'nanner'));
    expect(instrumentColor({ ...inst, color: '#3b82f6' }, modernTheme, undefined, 'fantasy')).toEqual(fitColorToTheme('#3b82f6', modernTheme));
    // Black blanks the channel: drawn in the row colour
    expect(instrumentColor({ ...inst, color: '#000000' }, modernTheme)).toEqual([modernTheme.colors.trackerRowEven, modernTheme.colors.trackerRowEven]);
  });

  it('gives every category and palette colour the same lightness in a theme', () => {
    const L = (hex: string) => { const n = parseInt(hex.slice(1), 16); const lin = [16, 8, 0].map((sh) => { const v = ((n >> sh) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2104542553 * Math.cbrt(0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2])
        + 0.793617785 * Math.cbrt(0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2])
        - 0.0040720468 * Math.cbrt(0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]); }; // OKLCH L
    const spreads: string[] = [];
    for (const theme of [modernTheme, ...hardcoreThemes.slice(0, 2)]) {
      for (const mode of ['category', 'c64', 'fantasy', 'nanner'] as const) {
        const ls = Array.from({ length: 31 }, (_, i) => L(instrumentColor({ id: i + 1, synthType: 'HivelySynth' } as Parameters<typeof instrumentColor>[0], theme, undefined, mode)[0]));
        const spread = Math.max(...ls) - Math.min(...ls);
        if (spread > 0.03) spreads.push(`${theme.id} ${mode}: ${spread.toFixed(3)}`);
      }
    }
    expect(spreads).toEqual([]);
  });

  it('category and picked colours read on every theme in Theme mode Light and Dark', () => {
    const problems: string[] = [];
    for (const [id, base] of all) {
      for (const mode of ['light', 'dark'] as const) {
        const theme = themeInMode(base, mode);
        if (theme === base) continue;
        const set = themeCategoryColors(theme);
        for (const category of COLOUR_CATEGORIES) problems.push(...clashes(`${id} ${mode} ${category}`, set[category], theme));
        for (const pick of ['#000000', '#ffffff', '#ef4444']) {
          problems.push(...clashes(`${id} ${mode} override ${pick}`, fitColorToTheme(pick, theme), theme).filter((p) => p.includes('contrast')));
        }
      }
    }
    expect(problems.slice(0, 20)).toEqual([]);
  });

  it('draws instrument digits darker than the note on a dark theme (PT2.3FC)', () => {
    const lum = (hex: string) => contrastRatio(hex, '#000000');
    for (const [text, digits] of Object.values(themeCategoryColors(modernTheme))) expect(lum(digits)).toBeLessThan(lum(text));
  });

  it('moves instrument digits away from light rows, never toward them (Musicline)', () => {
    const theme = resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: ['musicline'] }, formatThemeRegistry);
    const rows = theme.colors.trackerRowEven;
    expect(contrastRatio(rows, '#000000')).toBeGreaterThan(contrastRatio(rows, '#ffffff'));
    for (const [text, digits] of Object.values(themeCategoryColors(theme))) {
      expect(contrastRatio(digits, rows)).toBeGreaterThanOrEqual(contrastRatio(text, rows));
    }
  });
});

describe('Instrument Colors setting', () => {
  it('is off by default, and a save from before v16 is switched off', async () => {
    const { useSettingsStore } = await import('../useSettingsStore');
    expect(useSettingsStore.getState().instrumentColors).toBe(false);
    const migrate = useSettingsStore.persist.getOptions().migrate!;
    expect((await migrate({ instrumentColors: true }, 15) as { instrumentColors: boolean }).instrumentColors).toBe(false);
  });
});
