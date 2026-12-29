/**
 * SEQ-SELECTED-ROW-LOOK / INSTRUMENT-SELECTED-ROW-LOOK (owner 2026-12-27): in the bevel looks the selected line of the
 * order list was filled with the accent, which is fitted as text on the panel (InStereo: #290000, near black), and its
 * numbers (spans in the accent text class) kept the accent colour: 1.00:1 on the bar, so only their 1px shadow showed.
 * Both lists now take one rule: the pattern edit-row bar and a text that reads on it, no shadow on any child.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { LIST_SEL_APART, listSelection, pt23LookRegistry, resolveTheme } from '@/stores/formatTheme';
import { modernTheme } from '@/stores/useThemeStore';

const ROWS = ':is([data-order-list] [data-current], .instrument-list-item.bg-ft2-cursor)';
const rule = (file: string, selector: string): string => {
  const css = readFileSync(file, 'utf8');
  const at = css.indexOf(selector);
  expect(at, selector).toBeGreaterThan(-1);
  return css.slice(at, css.indexOf('}', at));
};
const themeOf = (key: string) => resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, pt23LookRegistry());

describe('selected line of the order list and the instrument list', () => {
  it('is one rule for both lists: bar, and one text colour on the row and every child', () => {
    const bevel = `[data-format-treatments~="bevel"] ${ROWS}`;
    expect(rule('src/styles/card-look.css', `${bevel} {`)).toContain('background-color: var(--ft-row-sel, var(--color-accent))');
    expect(rule('src/styles/card-look.css', `${bevel} :is(div, span, svg) {`)).toContain('color: var(--ft-row-sel-text, var(--color-text-inverse))');
  });

  it('has no text shadow on the row or on a child that carries a shadowed text class', () => {
    const none = rule('src/styles/pt23-look.css', `[data-format-treatments~="textShadow"] ${ROWS} :is(div, span),`);
    expect(none).toContain('text-shadow: none');
  });

  it('InStereo: the blue edit-row bar with white text, not the near-black accent', () => {
    const vars = themeOf('instereo2').layers?.cssVars;
    expect(vars?.['--ft-row-sel']).toBe('#334488');
    expect(vars?.['--ft-row-sel-text']).toBe('#ffffff');
  });

  it('reads at 4.5:1 and stands apart from both list backgrounds in every look that names a bar', () => {
    const seen = new Set<string>();
    const bad = Object.entries(pt23LookRegistry().formats).flatMap(([key, d]) => {
      const look = d.platform ?? key;
      if (seen.has(look)) return [];
      seen.add(look);
      const theme = themeOf(key);
      const vars = theme.layers?.cssVars;
      const bar = vars?.['--ft-row-sel'], text = vars?.['--ft-row-sel-text'];
      if (!bar || !text) return [];
      const lists = [vars?.['--ft-side-bg'] ?? theme.colors.bgSecondary, theme.colors.trackerRowEven];
      return contrastRatio(text, bar) >= 4.5 && lists.every((l) => contrastRatio(bar, l) >= LIST_SEL_APART) ? [] : [`${look}: ${text} on ${bar}, lists ${lists.join(' ')}`];
    });
    expect(bad).toEqual([]);
  });

  // PT-SAMPLE-BORDER-BLINKS (owner 2026-12-29): the ProTracker look drew the selected sample as an outline, and a
  // 380 ms flash overlay ran on it at every selection. Now the order list's bar, steady.
  it('ProTracker look: the same bar on both lists, no outline', () => {
    const pt = `[data-format-treatments~="panelBevel"] ${ROWS}`;
    const bar = rule('src/styles/pt23-look.css', `${pt} {`);
    expect(bar).toContain('background-color: var(--ft-row-sel, var(--color-tracker-row-current))');
    expect(bar).not.toContain('box-shadow');
    expect(rule('src/styles/pt23-look.css', `${pt} :is(div, span, svg) {`)).toContain('color: var(--ft-row-sel-text, var(--ft-value-text, var(--color-text)))');
    expect(readFileSync('src/styles/pt23-look.css', 'utf8')).not.toMatch(/\.instrument-list-item\.bg-ft2-cursor\s*\{[^}]*box-shadow/);
  });

  it('ProTracker look: the text reads at 4.5:1 on the bar and the bar stands apart from the list', () => {
    const bad = Object.keys(pt23LookRegistry().formats).flatMap((key) => {
      const theme = themeOf(key);
      if (!theme.layers?.treatments?.includes('panelBevel')) return [];
      const vars = theme.layers.cssVars;
      const value = vars?.['--ft-row-sel-text'] ?? vars?.['--ft-value-text'];
      const text = value && value.startsWith('#') ? value : theme.colors.text;
      const bar = vars?.['--ft-row-sel'] ?? theme.colors.trackerRowCurrent, list = theme.colors.trackerRowEven;
      return contrastRatio(text, bar) >= 4.5 && contrastRatio(bar, list) >= LIST_SEL_APART ? [] : [`${key}: ${text} on ${bar}, list ${list}`];
    });
    expect([...new Set(bad)]).toEqual([]);
  });

  it('the selected row does not flash or fade when the selection changes', () => {
    expect(readFileSync('src/components/instruments/InstrumentList.tsx', 'utf8')).not.toMatch(/select-flash|flashId/);
    expect(rule('src/styles/pt23-look.css', '[data-format-treatments~="panelBevel"] :is([data-order-list] [draggable], .instrument-list-item) :is(div, span) {')).toContain('transition: none');
  });

  it('names no bar when it would be lost in the list or no text reads on it', () => {
    expect(listSelection({ trackerRowCurrent: '#777777', text: '#ffffff' }, ['#757575'])).toBeUndefined();
    expect(listSelection({ trackerRowCurrent: '#777777', text: '#888888' }, ['#000000'])).toBeUndefined();
  });
});
