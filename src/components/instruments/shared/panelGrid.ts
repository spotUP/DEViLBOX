import type { CSSProperties } from 'react';

/**
 * Columns of a `grid` by the width of the panel it sits in, never the window's: as many columns as fit at
 * `minRem` each, at most `max` across. A window breakpoint (`sm:grid-cols-4`) gives a narrow editor panel in
 * a wide window the wide layout, so knobs overlap or are cut. Same repair as PARAM_CARD_GRID, with a cap so
 * the full-width look keeps its column count. `gapRem` is the column gap of the grid's own `gap-*` class.
 */
export const panelCols = (max: number, minRem: number, gapRem: number): CSSProperties => ({
  // 0.1px under the exact share, so rounding never drops the last column
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, max(${minRem}rem, (100% - ${(max - 1) * gapRem}rem) / ${max} - 0.1px)), 1fr))`,
});
