/**
 * ProTracker 2.3 look: every lucide icon the app renders has a pixel version (owner
 * 2026-12-07), swapped in by src/styles/pt23-icons.css under PIXEL_ICON_GATE (the look's
 * `panelBevel`, plus `pixelGrid` for the C64 and Amiga editor looks) and nowhere else. A new icon import fails here until `npx tsx tools/gen-pixel-icons.ts` is rerun.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { usedLucideIcons, lucideMarkup, PIXEL_ICON_CSS, PIXEL_ICON_GATE, PIXEL_ICON_GRID } from '../../tools/gen-pixel-icons';
import { pt23LookRegistry } from '../stores/formatTheme';

const rules = readFileSync(PIXEL_ICON_CSS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => l.trim());
const swapped = rules.find((r) => r.includes('svg.lucide:is(') && r.includes('mask:var(--pixel-icon)')) ?? '';

describe('ProTracker 2.3 pixel icons', () => {
  const names = usedLucideIcons();

  it('finds the icons the app imports', () => {
    expect(names.length).toBeGreaterThan(150);
    expect(names).toContain('Play');
    expect(names).toContain('Music2'); // read off a namespace import
  });

  it('has a pixel version of every icon and swaps it in under the look', () => {
    const missing = names.filter((name) => {
      const { cssClass } = lucideMarkup(name);
      const drawn = rules.some((r) => r.startsWith(`${PIXEL_ICON_GATE} svg.${cssClass}{--pixel-icon:url("data:image/svg+xml,`)
        && r.includes(`viewBox='0 0 ${PIXEL_ICON_GRID} ${PIXEL_ICON_GRID}' shape-rendering='crispEdges' fill='currentColor'`));
      return !drawn || !new RegExp(`\\.${cssClass}[,)]`).test(swapped);
    });
    expect(missing).toEqual([]);
  });

  it('leaves every other theme alone: each rule hangs off the look gate, which only the look sets', () => {
    for (const r of rules) expect(r.startsWith(PIXEL_ICON_GATE)).toBe(true);
    // Platforms a song can resolve to: ProTracker songs (and derivatives, in their own colours) sit on the layout platforms that set the gate.
    const gated = (): string[] => {
      const registry = pt23LookRegistry();
      const reachable = new Set(Object.values(registry.formats).flatMap((f) => (f.platform ? [f.platform] : [])));
      return [...reachable].filter((p) => registry.platforms[p]?.layers?.treatments?.includes('panelBevel'));
    };
    expect(gated()).toEqual(['protracker-2-3-devilbox-layout', 'soundtracker-pro-ii-devilbox-layout', 'syntracker-devilbox-layout']);
    expect(PIXEL_ICON_GATE).toBe(':is([data-format-treatments~="panelBevel"],[data-format-treatments~="pixelGrid"])');
  });
});
