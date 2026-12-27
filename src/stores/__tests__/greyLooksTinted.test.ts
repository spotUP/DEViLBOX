/**
 * Owner 2026-12-27 (GREY-LOOKS-TINT-ALL, "Tint all seven"): looks with a coloured panel had neutral grey buttons, button
 * edges or lists (report thoughts/spot/reports/grey-on-colour-looks-2026-12-27.md). Their cards now hold tones of the
 * panel colour, same rule as Delta Music (deltaMusicBlueLook.test.ts). Aegis Sonix and Game Music Creator had no card
 * value to change (derived shade of a white button, fitted panel edge): their cases are at the end.
 */
import { expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { BEVEL_MIN_EDGE, brightest, formatThemeRegistry, LIST_SEL_APART, resolveTheme, TINTED, tonalBevel } from '../formatTheme';
import { modernTheme } from '../useThemeStore';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const spread = (hex: string) => Math.max(...rgb(hex)) - Math.min(...rgb(hex));
const look = (key: string) => resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, formatThemeRegistry);

// format key, panel, and the parts that were grey with their new colour
const LOOKS: [string, string, Record<string, string>][] = [
  ['fmtracker', '#003d7d', { '--ft-btn-bg': '#185595' }],
  ['pretracker.prt', '#93625f', { '--ft-btn-bg': '#7b4a47', '--ft-btn-border': '#c3928f' }],
  ['stm', '#a85400', { '--ft-btn-border': '#e8a460' }],
  ['s3m', '#a69255', { '--ft-btn-bg': '#beaa6d' }],
  ['zoundmonitor', '#224466', { '--ft-btn-border': '#7799bb', '--ft-side-bg': '#46688a' }],
];

it.each(LOOKS)('%s: no grey button, button edge, bevel or list on the coloured panel, and text reads', (key, panel, parts) => {
  const t = look(key), c = t.colors, v = t.layers?.cssVars ?? {};
  expect(c.bgSecondary).toBe(panel);
  for (const [name, colour] of Object.entries(parts)) expect(v[name as `--ft-${string}`], name).toBe(colour);
  const grey = (['--ft-btn-bg', '--ft-btn-border', '--ft-bevel-light', '--ft-bevel-dark', '--ft-side-bg'] as const)
    .filter((name) => v[name] && spread(v[name]!) < TINTED).map((name) => `${name} ${v[name]}`);
  expect(grey).toEqual([]);
  const side = v['--ft-side-bg'] ?? panel;
  // a look without its own button text takes the stylesheet's; only a card's own pair is checked here
  if (v['--ft-btn-text']) expect(contrastRatio(v['--ft-btn-text'], v['--ft-btn-bg']!)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(v['--ft-side-text'] ?? c.text, side)).toBeGreaterThanOrEqual(4.5);
  if (v['--ft-row-sel']) expect(contrastRatio(v['--ft-row-sel'], side)).toBeGreaterThanOrEqual(LIST_SEL_APART);
});

// Owner 2026-12-27, the two looks left ("Tint these two"): their grey came from derived colours, not from a card value.
it('Aegis Sonix: the edges of the white buttons are shades of the blue panel, not grey', () => {
  const t = look('iffsmus'), v = t.layers?.cssVars ?? {};
  expect(t.colors.bgSecondary).toBe('#0000aa');
  expect(v['--ft-btn-bg']).toBe('#ffffff'); // the face stays the white of the original
  expect([v['--ft-bevel-light'], v['--ft-bevel-dark']]).toEqual(['#b3b3e6', '#6666cc']);
  // Both edges show on the white face by the audit's own measure (brightest channel), and the dark one on the blue panel.
  expect(255 - brightest(v['--ft-bevel-dark']!)).toBeGreaterThanOrEqual(BEVEL_MIN_EDGE);
  expect(contrastRatio(v['--ft-bevel-light']!, '#ffffff')).toBeGreaterThanOrEqual(1.5);
  expect(contrastRatio(v['--ft-bevel-dark']!, t.colors.bgSecondary)).toBeGreaterThanOrEqual(1.5);
  for (const edge of [v['--ft-bevel-light']!, v['--ft-bevel-dark']!]) expect(spread(edge)).toBeGreaterThanOrEqual(TINTED);
});

it('Game Music Creator: the light panel edge is the shadow tone of its own screen, not grey', () => {
  const c = look('gamemusiccreator').colors;
  expect(c.bgSecondary).toBe('#efcebd');
  expect(c.borderLight).toBe('#ad8c73');
  expect(spread(c.borderLight)).toBeGreaterThanOrEqual(TINTED);
  expect(contrastRatio(c.borderLight, c.bgSecondary)).toBeGreaterThanOrEqual(1.5);
});

it('a white face on a grey panel keeps its grey shades', () => {
  expect(tonalBevel('#ffffff', '#808080')).toEqual(tonalBevel('#ffffff'));
  expect(tonalBevel('#ffffff')).toEqual({ light: '#e0e0e0', dark: '#b3b3b3' });
});
