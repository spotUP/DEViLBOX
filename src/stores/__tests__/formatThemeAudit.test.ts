/**
 * Audit of every registered format look (THEME-PALETTE-ALL, owner 2026-12-16): flat bevels, unset card keys,
 * and text / scope contrast, read from the resolved theme the app shows.
 * AUDIT_OUT=<file> writes the per-look table (markdown) for
 * thoughts/shared/design/editor-palettes/format-theme-audit-2026-12-16.md; a rerun shows what remains.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@components/ui/controlColor';
import { BEVEL_MIN_EDGE, BEVEL_NO_HIGHLIGHT_ROOM, brightest, CHROME_FLOOR, formatThemeRegistry, PANEL_FLOOR, resolveTheme, surfaceStep, tonalBevel } from '../formatTheme';
import { GRID_ROWS, GRID_TEXT, MUTED_CONTRAST } from '../themeContrast';
import { modernTheme } from '../useThemeStore';

const CARD_KEYS = { btnBg: '--ft-btn-bg', btnBorder: '--ft-btn-border', scope: '--ft-scope-trace', sideBg: '--ft-side-bg', labelText: '--ft-label-text' } as const;
const HEX = /^#[0-9a-f]{6}$/i;

function flagsOf(slug: string): string[] {
  const key = Object.entries(formatThemeRegistry.formats).find(([, f]) => f.platform === slug)?.[0];
  if (!key) return ['(no format key)'];
  const t = resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, formatThemeRegistry);
  const v = t.layers?.cssVars ?? {}, c = t.colors, panel = c.bgSecondary.toLowerCase();
  const flags: string[] = [];
  const light = (v['--ft-bevel-light'] ?? c.borderLight).toLowerCase(), dark = (v['--ft-bevel-dark'] ?? c.border).toLowerCase();
  // A look with the flat treatment has no bevel on purpose (text-mode editors); only an unintended flat pair is a flag.
  if (light === dark && dark === panel && !t.layers?.treatments?.includes('flat')) flags.push('flat bevel');
  // THEME-BEVEL-TONE: every non-flat pair is its surface's own tone (on black the shadow edge is black, so no half-bevel flag).
  const btnBg = v['--ft-btn-bg'];
  const surfaces = { bevel: btnBg && HEX.test(btnBg) ? btnBg : panel, panel, bar: panel };
  for (const [name, surface] of Object.entries(surfaces)) {
    const l = v[`--ft-${name}-light`]?.toLowerCase(), d = v[`--ft-${name}-dark`]?.toLowerCase();
    if (!l || !d || l === d) continue;
    // The product's own call (tonalLayers): only button edges get the panel, and tonalBevel uses it only for a neutral
    // no-room face on a tinted panel (GREY-LOOKS-TINT-ALL). Every other pair is still the surface's own tone.
    const edge = tonalBevel(surface, name === 'bevel' ? panel : undefined);
    if (![`${edge.light}|${edge.dark}`, `${edge.dark}|${edge.light}`].includes(`${l}|${d}`)) flags.push(`${name} bevel not tonal`);
    // THEME-PANEL-FLOOR: both edges show, unless the surface is already at white / black.
    const [hi, lo] = [l, d].sort((a, b) => brightest(b) - brightest(a));
    // A surface with no room to white has its light edge below it (tonalBevel): that edge must still stand off the face.
    const noRoom = 255 - brightest(surface) < BEVEL_NO_HIGHLIGHT_ROOM;
    if (noRoom ? contrastRatio(hi, surface) < 1.15 : brightest(hi) - brightest(surface) < BEVEL_MIN_EDGE && brightest(hi) < 255) flags.push(`${name} light edge faint`);
    if (brightest(surface) - brightest(lo) < BEVEL_MIN_EDGE && brightest(lo) > 0) flags.push(`${name} dark edge faint`);
  }
  // THEME-PANEL-FLOOR: chrome above the floor (the pattern grid keeps its own black), buttons and fields a step off the panel.
  if (brightest(c.bg) < CHROME_FLOOR) flags.push(`bg ${c.bg} under floor`);
  if (brightest(panel) < PANEL_FLOOR) flags.push(`panel ${panel} under floor`);
  if (HEX.test(v['--ft-side-bg'] ?? '') && brightest(v['--ft-side-bg']) < PANEL_FLOOR) flags.push('side list under floor');
  const step = (face: string) => Math.abs(brightest(face) - brightest(panel)) >= surfaceStep(panel) || brightest(face) === 255;
  if (!step(c.bgTertiary)) flags.push('field on panel');
  if (btnBg && HEX.test(btnBg) && !step(btnBg)) flags.push('button on panel');
  if (brightest(c.border) >= brightest(panel)) flags.push('border edge not dark');
  for (const [name, cssVar] of Object.entries(CARD_KEYS)) if (!v[cssVar]) flags.push(`no ${name}`);
  const label = v['--ft-label-text'] ?? c.text;
  if (HEX.test(label) && contrastRatio(label, panel) < 4.5) flags.push(`label ${contrastRatio(label, panel).toFixed(1)}`);
  if (contrastRatio(c.textMuted, panel) < 4.5) flags.push(`muted ${contrastRatio(c.textMuted, panel).toFixed(1)}`);
  // TrackScopesStrip: a trace without a panel frame draws on the pattern's row colour, a framed one on the panel.
  const trace = v['--ft-scope-trace'];
  const scopeBg = t.layers?.treatments?.includes('panelFrame') ? panel : c.trackerRowEven;
  if (trace && HEX.test(trace) && HEX.test(scopeBg) && contrastRatio(trace, scopeBg) < MUTED_CONTRAST) flags.push(`scope ${contrastRatio(trace, scopeBg).toFixed(1)}`);
  // THEME-GRID-CONTRAST: pattern cells and row numbers read at 3:1 on both row colours.
  const colors = c as unknown as Record<string, string | undefined>;
  for (const fg of GRID_TEXT) for (const bg of GRID_ROWS) {
    const [f, b] = [colors[fg], colors[bg]];
    if (f && b && HEX.test(f) && HEX.test(b) && contrastRatio(f, b) < MUTED_CONTRAST) flags.push(`${fg} ${contrastRatio(f, b).toFixed(1)}`);
  }
  return flags;
}

const GT_FAMILY = ['goattracker-2', 'sid-factory-ii', 'cheesecutter', 'sid-wizard'];

describe('format theme audit', () => {
  const rows = Object.keys(formatThemeRegistry.platforms).sort().map((slug) => [slug, flagsOf(slug)] as const);

  it('writes the table when AUDIT_OUT is set', () => {
    if (!process.env.AUDIT_OUT) return;
    // A "no <key>" flag is key presence only. The note column says when the owner closed the card as it is, so a rerun does not list it as open.
    const cards: { name: string; noshot?: string; why?: string; device?: string }[] = JSON.parse(readFileSync('thoughts/shared/design/editor-palettes/palettes.json', 'utf8')).cards;
    const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const note = new Map(cards.map((c) => [slugOf(c.name), c.noshot?.startsWith('owner') || /accepted as final/.test(c.why ?? '') ? 'owner accepted' : c.device ? 'device look, hand-picked' : '']));
    const table = ['| theme | flags | fixed | note |', '|---|---|---|---|', ...rows.map(([s, f]) => `| ${s} | ${f.join(', ') || '-'} | ${f.length ? 'no' : 'yes'} | ${f.length ? note.get(s) ?? '' : ''} |`)];
    writeFileSync(process.env.AUDIT_OUT, `${table.join('\n')}\n`);
  });

  it('every look draws its bevels in its own surface tone', () => {
    expect(rows.filter(([, f]) => f.some((x) => x.endsWith('bevel not tonal')))).toEqual([]);
  });

  it('every look keeps chrome above the floor, buttons a step off the panel and two visible bevel tones', () => {
    const floor = /under floor|on panel|edge faint|edge not dark/;
    expect(rows.filter(([, f]) => f.some((x) => floor.test(x)))).toEqual([]);
  });

  it('every look has a scope trace and pattern cells that read on the rows', () => {
    const grid = new RegExp(`^(scope|${GRID_TEXT.join('|')}) `);
    expect(rows.filter(([, f]) => f.some((x) => grid.test(x)))).toEqual([]);
  });

  it.each(GT_FAMILY)('%s has real bevels, every card key and readable text and scope', (slug) => {
    expect(rows.find(([s]) => s === slug)?.[1]).toEqual([]);
  });
});
