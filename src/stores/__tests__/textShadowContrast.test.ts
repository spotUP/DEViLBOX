/**
 * Every look that draws the 1px panel text shadow (treatment `textShadow`, src/styles/pt23-look.css) keeps its
 * shadow colour apart from the text drawn over it. Source of the colours: thoughts/shared/design/editor-palettes/palettes.json
 * (card `shadow`, chrome `textShadow`), through tools/gen-format-themes.ts.
 * Floor 3:1, the WCAG 2.1 SC 1.4.11 minimum for telling two adjacent graphical shapes apart: under it the
 * shadow reads as a second, blurred copy of the glyph and not as a shadow.
 * Colours are read as the page gets them: `resolveTheme` per format, one row per look.
 * Checked text: `textSecondary`, the fixed-label colour the rule shadows; primary and inverse text drop the shadow.
 */
import { describe, expect, it } from 'vitest';
import { pt23LookRegistry, resolveTheme } from '../formatTheme';
import { modernTheme } from '../useThemeStore';

const SHADOW_FLOOR = 3;

const luminance = (hex: string): number => {
  const n = parseInt(hex.slice(1, 7), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const HEX = /^#[0-9a-f]{6}$/i;
// Open (ledger THEME-TEXT-SHADOW-OPEN): these two take the shadow from the border token, not from a palettes.json shadow key.
const OPEN = new Set(['protracker-2-3-devilbox-layout', 'scream-tracker-3']);

describe('panel text shadow', () => {
  it(`is at least ${SHADOW_FLOOR}:1 from the label text it sits behind, in every look`, () => {
    const seen = new Set<string>();
    const rows = Object.entries(pt23LookRegistry().formats).flatMap(([key, d]) => {
      const look = d.platform ?? key;
      if (seen.has(look) || OPEN.has(look)) return [];
      seen.add(look);
      const theme = resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, pt23LookRegistry());
      if (!theme.layers?.treatments?.includes('textShadow')) return [];
      const text = theme.colors.textSecondary;
      const shadow = theme.layers.cssVars?.['--ft-text-shadow'] ?? theme.colors.border;
      if (!HEX.test(text) || !HEX.test(shadow)) return [`${look}: text ${text} shadow ${shadow} (not measurable)`];
      const ratio = contrast(text, shadow);
      return ratio < SHADOW_FLOOR ? [`${look} (${key}): text ${text} shadow ${shadow} panel ${theme.colors.bgSecondary} ${ratio.toFixed(2)}:1`] : [];
    });
    expect(rows).toEqual([]);
  });
});
