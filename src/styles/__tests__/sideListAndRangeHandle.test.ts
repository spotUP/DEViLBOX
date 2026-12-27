/**
 * SEQ-EDITOR-GREY-BACKGROUND (owner 2026-12-27, Delta Music 2: "the seq editor has a grey bg should match the blue theme
 * instead"): the look's black order list (#000000) was lifted to the panel floor and stood #3a3a3a in a #4455cc panel.
 * A list the floor would turn grey in a coloured panel takes the panel colour; a tinted list keeps its lifted tint.
 *
 * DUB-DECK-RANGE-THUMBS-ROUND (same day): native range inputs kept the round handle outside the ProTracker 2.3 look.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/components/ui/controlColor';
import { floorSurface, pt23LookRegistry, resolveTheme, TINTED } from '@/stores/formatTheme';
import { modernTheme } from '@/stores/useThemeStore';

const reg = pt23LookRegistry();
const themeOf = (key: string) => resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }, reg);
const spread = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(...c) - Math.min(...c);
};

describe('order list colour of a look', () => {
  it('is the blue panel in Delta Music 2, not the grey of the lifted black', () => {
    const theme = themeOf('deltamusic2');
    expect(theme.colors.bgSecondary).toBe('#4455cc');
    expect(theme.layers?.cssVars?.['--ft-side-bg']).toBe('#4455cc');
  });

  it('is never a lifted grey in a coloured panel, keeps a lifted tint, and its own text reads on it', () => {
    const seen = new Set<string>();
    const bad: string[] = [];
    for (const [key, d] of Object.entries(reg.formats)) {
      const look = d.platform ?? key;
      if (seen.has(look)) continue;
      seen.add(look);
      const own = { ...reg.platforms[look]?.layers?.cssVars, ...d.layers?.cssVars }['--ft-side-bg'];
      if (!own || !/^#[0-9a-f]{6}$/i.test(own)) continue;
      const theme = themeOf(key);
      const panel = theme.colors.bgSecondary;
      const vars = theme.layers?.cssVars;
      const side = vars?.['--ft-side-bg'];
      const lifted = floorSurface(own);
      const grey = lifted !== own && spread(lifted) < TINTED && spread(panel) >= TINTED;
      if (side !== (grey ? panel : lifted)) bad.push(`${look}: list ${side}, own ${own}, panel ${panel}`);
      const text = vars?.['--ft-side-text'];
      if (grey && text && contrastRatio(text, panel) < 4.5) bad.push(`${look}: list text ${text} on ${panel}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('native range input in the pixel looks', () => {
  const css = readFileSync('src/styles/card-look.css', 'utf8');
  const SCOPE = ':is([data-format-treatments~="pixelGrid"], [data-format-treatments~="bevel"], [data-format-device]):not([data-format-treatments~="panelBevel"], [data-format-treatments~="vector"]) input[type="range"]';
  const rule = (part: string) => {
    const at = css.indexOf(`${SCOPE}${part} {`);
    expect(at, part).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('}', at));
  };

  it.each(['::-webkit-slider-thumb', '::-moz-range-thumb'])('has a square handle with an edge in the text colour (%s)', (part) => {
    expect(rule(part)).toContain('border-radius: 0');
    expect(rule(part)).toContain('border: 1px solid var(--color-text)');
  });

  it.each(['::-webkit-slider-runnable-track', '::-moz-range-track'])('has a square groove in a colour fitted to the panel (%s)', (part) => {
    expect(rule(part)).toContain('border-radius: 0');
    expect(rule(part)).toContain('background: var(--color-text-muted)');
  });

  it('leaves the ProTracker 2.3 look its own handle', () => {
    expect(readFileSync('src/styles/pt23-components.css', 'utf8')).toContain('[data-format-treatments~="panelBevel"] input[type="range"]::-webkit-slider-thumb {');
  });
});
