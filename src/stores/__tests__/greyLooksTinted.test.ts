/**
 * Owner 2026-12-27 (GREY-LOOKS-TINT-ALL, "Tint all seven"): looks with a coloured panel had neutral grey buttons, button
 * edges or lists (report thoughts/spot/reports/grey-on-colour-looks-2026-12-27.md). Their cards now hold tones of the
 * panel colour, same rule as Delta Music (deltaMusicBlueLook.test.ts). Aegis Sonix and Game Music Creator have no card
 * value to change: their grey is the derived shade of a white button and a fitted panel edge.
 */
import { expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { formatThemeRegistry, LIST_SEL_APART, resolveTheme, TINTED } from '../formatTheme';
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
