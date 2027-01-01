/** What a finger on the phone's pattern does to the row: the grid follows the finger, so up is forward. */

/** Rows a quick flick goes on after the finger has left. */
export const FLICK_ROWS = 4;

/** Whole rows in `pixels` of drag, and the pixels left over for the next movement: a slow drag moves by a few at a time. */
export function takeWholeRows(pixels: number, rowHeight: number): { rows: number; rest: number } {
  const rows = Math.trunc(pixels / rowHeight) || 0;
  return { rows, rest: pixels - rows * rowHeight };
}

/** The row `rows` further on, kept inside the pattern: past an end it is the end. */
export function rowAfterDrag(row: number, rows: number, patternLength: number): number {
  return Math.max(0, Math.min(patternLength - 1, row + rows));
}
