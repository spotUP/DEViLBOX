import { contrastRatio } from '@/components/ui/controlColor';
import type { ThemeColors } from './useThemeStore';

/**
 * Which token pairs must be readable, and the pass that makes a derived theme
 * meet them. One table for the app (`readableColors`, run on every format
 * theme by `resolveTheme`) and for the test that holds every theme to it
 * (src/stores/__tests__/themeContrast.test.ts).
 */
/** WCAG AA for body text. */
export const TEXT_CONTRAST = 4.5;
/** Muted text (WCAG AA large text / UI component). */
export const MUTED_CONTRAST = 3;
/** A border that stays visible on its surface. */
export const BORDER_CONTRAST = 1.5;
/** A recessed divider (darker than every panel) against the panel colour it separates. */
export const DIVIDER_CONTRAST = 1.2;

export type ContrastToken = 'bg' | 'bgSecondary' | 'bgTertiary' | 'bgHover' | 'bgActive' | 'border' | 'borderLight'
  | 'accent' | 'accentSecondary' | 'accentHighlight' | 'text' | 'textSecondary' | 'textMuted' | 'textInverse' | 'error' | 'success' | 'warning'
  | 'trackerRowEven' | 'trackerRowOdd' | 'trackerRowCurrent' | 'currentRowText' | 'trackerCursorRowText' | 'vuMeter' | GridToken;
/** Pattern-grid text (THEME-GRID-CONTRAST). The optional format roles fall back to required tokens when unset, and are skipped then. */
type GridToken = 'cellNote' | 'cellInstrument' | 'cellVolume' | 'cellEffect'
  | 'trackerNote' | 'trackerEffectParam' | 'trackerLineNumber' | 'trackerLineNumberBeat';
export const GRID_TEXT: readonly GridToken[] = ['cellNote', 'cellInstrument', 'cellVolume', 'cellEffect', 'trackerNote', 'trackerEffectParam', 'trackerLineNumber', 'trackerLineNumberBeat'];
export const GRID_ROWS: readonly ContrastToken[] = ['trackerRowEven', 'trackerRowOdd'];
const PANELS = ['bg', 'bgSecondary', 'bgTertiary'] as const;
const SURFACES = [...PANELS, 'bgHover', 'bgActive'] as const;
const ACCENTS: ContrastToken[] = ['accent', 'accentSecondary', 'accentHighlight', 'error', 'success', 'warning'];

/**
 * [foreground tokens, background tokens, minimum ratio], in the order the pass fits them.
 * The Button variants of src/index.css are rows of this table: .btn is text on
 * bgTertiary / bgHover / bgActive, .btn-ghost textSecondary on a panel and text on
 * bgHover, .btn-primary textInverse on accent and (hover) accentSecondary.
 */
export const CONTRAST_RULES: readonly (readonly [readonly ContrastToken[], readonly ContrastToken[], number])[] = [
  [['text', 'textSecondary'], SURFACES, TEXT_CONTRAST],
  [['textMuted'], SURFACES, MUTED_CONTRAST],
  [ACCENTS, PANELS, TEXT_CONTRAST],
  [['textInverse'], ACCENTS, TEXT_CONTRAST],
  // `border` is not a row: it is a divider, held by `dividerReads` below.
  [['borderLight'], PANELS, BORDER_CONTRAST],
  [GRID_TEXT, GRID_ROWS, MUTED_CONTRAST],
  // The channel meters stand on the rows, and the edit row draws its text on its own bar.
  [['vuMeter'], GRID_ROWS, MUTED_CONTRAST],
  [['currentRowText', 'trackerCursorRowText'], ['trackerRowCurrent'], MUTED_CONTRAST],
];

const WHITE = '#ffffff';
const BLACK = '#000000';
const HEX = /^#[0-9a-f]{6}$/i;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const worst = (fg: string, bgs: readonly string[]) => Math.min(...bgs.map((bg) => contrastRatio(fg, bg)));
/** Rises with luminance. */
const lightness = (color: string) => contrastRatio(color, BLACK);
/** Lightness change only: toward white or black, the hue stays. */
const mix = (hex: string, pole: string, t: number) => {
  const [a, b] = [channels(hex), channels(pole)];
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const distance = (a: string, b: string) => channels(a).reduce((sum, v, i) => sum + (v - channels(b)[i]) ** 2, 0);

/**
 * `fg` if it already reads on every `bgs`; else the nearest palette colour that does; else `fg` lightened or darkened until it does.
 * `like`: a colour whose side of the surfaces `fg` moves to (lesser text follows the primary text, so labels on a mid-tone panel never turn near-white beside dark text).
 * `keepSide`: never cross to the other pole (a bevel edge that flips side turns the bevel inside out; THEME-PANEL-FLOOR).
 */
export function fit(fg: string, bgs: readonly string[], min: number, palette?: readonly string[], like = fg, keepSide = false): string {
  if (!HEX.test(fg) || worst(fg, bgs) >= min) return fg;
  const inPalette = palette?.filter((p) => HEX.test(p) && worst(p, bgs) >= min).sort((a, b) => distance(a, fg) - distance(b, fg))[0];
  if (inPalette) return inPalette;
  // Stay on the colour's own side of the surfaces when that side can reach the ratio.
  const mean = bgs.reduce((sum, bg) => sum + lightness(bg), 0) / bgs.length;
  const [own, other] = lightness(like) >= mean ? [WHITE, BLACK] : [BLACK, WHITE];
  const pole = keepSide || worst(own, bgs) >= min || worst(own, bgs) >= worst(other, bgs) ? own : other;
  for (let t = 0.04; t < 1; t += 0.04) {
    const candidate = mix(fg, pole, t);
    if (worst(candidate, bgs) >= min) return candidate;
  }
  return pole;
}

/**
 * The `border` rule. A divider reads in one of two ways: as an outline (BORDER_CONTRAST on every panel, the
 * old rule, what every hardware look does), or as a recessed edge: darker than every panel it can sit between
 * and DIVIDER_CONTRAST below the panel colour (the Modern theme; a line darker than a dark floor cannot reach
 * 1.5 on it, pure black reaches 1.15 on #141518).
 */
export function dividerReads(colors: Pick<ThemeColors, 'border' | (typeof PANELS)[number]>): boolean {
  const panels = PANELS.map((key) => colors[key]);
  if (!HEX.test(colors.border) || worst(colors.border, panels) >= BORDER_CONTRAST) return true;
  return panels.every((panel) => lightness(colors.border) < lightness(panel)) && contrastRatio(colors.border, colors.bgSecondary) >= DIVIDER_CONTRAST;
}

/**
 * `colors` with every CONTRAST_RULES pair readable. Foregrounds move first; a
 * surface moves only when neither white nor black text could be read on it
 * (mid-tone panels). `palette`: the
 * hardware colours a palette-limited look may use, tried first.
 */
export function readableColors<T extends Pick<ThemeColors, ContrastToken>>(colors: T, palette?: readonly string[]): T {
  const out: T = { ...colors };
  const o = out as Partial<Record<ContrastToken, string>>;
  // Text keeps its side of the panel unless the other side reads clearly better there.
  const [own, other] = lightness(out.text) >= lightness(out.bgSecondary) ? [WHITE, BLACK] : [BLACK, WHITE];
  const textPole = contrastRatio(own, out.bgSecondary) >= 0.9 * contrastRatio(other, out.bgSecondary) ? own : other;
  for (const key of SURFACES) o[key] = fit(out[key], [textPole], TEXT_CONTRAST, palette);
  for (const [fgs, bgs, min] of CONTRAST_RULES) {
    for (const fg of fgs) {
      const value = o[fg];
      if (value === undefined) continue;
      const like = fg === 'textSecondary' || fg === 'textMuted' ? out.text : undefined;
      o[fg] = fit(value, bgs.flatMap((bg) => o[bg] ?? []), min, palette, like);
    }
  }
  // keepSide: a bevel edge that flips side turns the bevel inside out (THEME-PANEL-FLOOR).
  if (!dividerReads(out)) out.border = fit(out.border, PANELS.map((key) => out[key]), BORDER_CONTRAST, palette, undefined, true);
  return out;
}

/**
 * Automation lane curve colours: the theme's lane accents, fitted to stay visible on
 * the tracker rows they are drawn over (accents are only held to the panels, and a
 * look like ProTracker 2.3 has dark accents on grey panels over a black grid).
 */
export function laneCurveColors(colors: Pick<ThemeColors, 'accentSecondary' | 'accentHighlight' | 'trackerRowEven' | 'trackerRowOdd'>): { global: string; dub: string } {
  const rows = [colors.trackerRowEven, colors.trackerRowOdd];
  return {
    global: fit(colors.accentSecondary, rows, MUTED_CONTRAST),
    dub: fit(colors.accentHighlight, rows, MUTED_CONTRAST),
  };
}
