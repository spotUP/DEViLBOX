/**
 * No panel in this folder lays out a grid by the window's width. A panel sits in a column of the editor,
 * so `sm:grid-cols-4` gives a 360 px panel in a 1440 px window four columns: knobs overlap or are cut
 * (Monique, MAMECMI, then 21 more files). Grids take their column count from their own width:
 * `panelCols` (shared/panelGrid.ts) or PARAM_CARD_GRID (shared/ParamSection.tsx).
 * A rule over the source of the whole folder, so a new panel cannot bring the fault back.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { panelCols } from '../../shared/panelGrid';

const FOLDER = join(__dirname, '..');
const BREAKPOINT_GRID = /\b(?:sm|md|wide|lg|xl|2xl):(?:grid-cols|col-span)-[\w[\]-]+/g;

function panelSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === '__tests__' ? [] : panelSources(join(dir, e.name)))
      : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);
}

describe('instrument panels lay out by their own width', () => {
  it('no grid column count or span follows a window breakpoint', () => {
    const files = panelSources(FOLDER);
    expect(files.length).toBeGreaterThan(100);
    const faults = files.flatMap((file) =>
      readFileSync(file, 'utf8').split('\n').flatMap((line, i) =>
        (line.match(BREAKPOINT_GRID) ?? []).map((cls) => `${file.slice(FOLDER.length + 1)}:${i + 1} ${cls}`)));
    expect(faults).toEqual([]);
  });

  it('panelCols fills by the panel width, capped at the full-width column count, one column never wider than the panel', () => {
    expect(panelCols(4, 7, 0.5).gridTemplateColumns).toBe(
      'repeat(auto-fill, minmax(min(100%, max(7rem, (100% - 1.5rem) / 4 - 0.1px)), 1fr))');
  });
});
