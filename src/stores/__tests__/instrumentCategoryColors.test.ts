/**
 * Every theme gets its own instrument category colours, and none of them may clash with that theme: each reads
 * on the pattern rows (WCAG contrast) and keeps a distance from the cursor row, the caret, the selection and the
 * normal note text. Walks the user themes and every format theme of both registries.
 */
import { describe, it, expect } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { hardcoreThemes, modernTheme, themes, type Theme } from '../useThemeStore';
import { formatThemeRegistry, pt23LookRegistry, resolveTheme } from '../formatTheme';
import {
  COLOUR_CATEGORIES, CONTRAST_FLOOR, MIN_AVOID_DISTANCE, MIN_TEXT_DISTANCE,
  colourDistance, fitColorToTheme, instrumentCategory, instrumentColor, themeCategoryColors, themeSurfaces, washOn,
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
});

describe('Instrument Colors setting', () => {
  it('is off by default, and a save from before v16 is switched off', async () => {
    const { useSettingsStore } = await import('../useSettingsStore');
    expect(useSettingsStore.getState().instrumentColors).toBe(false);
    const migrate = useSettingsStore.persist.getOptions().migrate!;
    expect((await migrate({ instrumentColors: true }, 15) as { instrumentColors: boolean }).instrumentColors).toBe(false);
  });
});
