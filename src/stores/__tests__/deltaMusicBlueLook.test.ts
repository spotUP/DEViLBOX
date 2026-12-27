/**
 * Owner 2026-12-27 (DELTAMUSIC-GREY-ON-BLUE): "deltamusic has grey components on blue bg now not nice make them a
 * lighter blue tone". The Delta Music card in palettes.json still held the grey first guess (button, list, labels,
 * beat row) under a panel re-measured as blue. No surface or edge of the two Delta Music looks is grey, and text reads.
 */
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { formatThemeRegistry, LIST_SEL_APART, resolveTheme, TINTED } from '../formatTheme';
import { modernTheme } from '../useThemeStore';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const spread = (hex: string) => Math.max(...rgb(hex)) - Math.min(...rgb(hex));
const blue = (hex: string) => spread(hex) >= TINTED && rgb(hex)[2] === Math.max(...rgb(hex));
const look = (key: string) => resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, formatThemeRegistry);

const SURFACE_VARS = ['--ft-btn-bg', '--ft-btn-border', '--ft-bevel-light', '--ft-bevel-dark', '--ft-side-bg', '--ft-panel-light', '--ft-panel-dark', '--ft-bar-light', '--ft-bar-dark'] as const;
const SURFACE_TOKENS = ['bg', 'bgSecondary', 'bgTertiary', 'bgHover', 'bgActive', 'border', 'borderLight', 'trackerHeaderBg'] as const;

describe.each(['deltamusic1', 'deltamusic2'])('%s look has no grey component on its blue panel', (key) => {
  const t = look(key), c = t.colors, v = t.layers?.cssVars ?? {};

  it('every chrome surface and edge is a blue tone', () => {
    const grey = [
      ...SURFACE_VARS.filter((name) => v[name] && !blue(v[name]!)).map((name) => `${name} ${v[name]}`),
      ...SURFACE_TOKENS.filter((name) => !blue(c[name] ?? '')).map((name) => `${name} ${c[name]}`),
    ];
    expect(grey).toEqual([]);
    // The labels are the look's light blue, lifted until they read; never a neutral grey.
    expect(rgb(v['--ft-label-text']!)[2]).toBeGreaterThan(rgb(v['--ft-label-text']!)[0]);
    // The beat row of the black grid stays black (it was the grey of the first guess).
    expect(c.trackerRowHighlight2).toBe('#000000');
  });

  it('text reads at 4.5:1 on panel, field and list, and the selected list line stands out', () => {
    const side = v['--ft-side-bg']!;
    expect(contrastRatio(c.text, c.bgSecondary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.text, c.bgTertiary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--ft-side-text'] ?? c.text, side)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--ft-label-text']!, c.bgSecondary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--ft-row-sel']!, side)).toBeGreaterThanOrEqual(LIST_SEL_APART);
    expect(contrastRatio(v['--ft-row-sel-text']!, v['--ft-row-sel']!)).toBeGreaterThanOrEqual(4.5);
  });
});

it('Delta Music 1: panel, field, list and button are four lighter steps of one blue, button text reads', () => {
  const t = look('deltamusic1'), v = t.layers?.cssVars ?? {};
  const steps = [t.colors.bgSecondary, t.colors.bgTertiary, v['--ft-side-bg']!, v['--ft-btn-bg']!];
  expect(steps).toEqual(['#4455bb', '#5061c7', '#5667cd', '#5c6dd3']);
  expect(contrastRatio(v['--ft-btn-text']!, v['--ft-btn-bg']!)).toBeGreaterThanOrEqual(4.5);
});
