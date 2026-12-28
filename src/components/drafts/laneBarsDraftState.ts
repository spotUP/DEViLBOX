/**
 * Cells of the one-bar-per-row lane look (LaneBarsLook.tsx). A lane is one cell per pattern row,
 * in the stored form of thoughts/shared/plans/2026-12-27-automation-lanes-as-effect-commands.md
 * section 3: a number is a Set (0 to 1), 'slide' moves towards the next Set, null is no command
 * (the last value holds). A slide run always has a Set directly before and after it.
 */
export type BarCell = number | 'slide' | null;
export type BarTool = 'paint' | 'ramp' | 'erase';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const span = (cells: BarCell[], a: number, b: number): [number, number] =>
  [Math.max(0, Math.min(a, b)), Math.min(cells.length - 1, Math.max(a, b))];

/** Lane points as cells: a straight ramp is Set, Slides, Set; a held value needs no further command. */
export function cellsFromPoints(points: { row: number; value: number }[], rows: number): BarCell[] {
  let cells: BarCell[] = Array<BarCell>(rows).fill(null);
  points.forEach((p, i) => {
    const prev = points[i - 1];
    if (!prev) cells[p.row] = p.value;
    else if (Math.abs(prev.value - p.value) > 0.0005) cells = rampBars(cells, prev.row, prev.value, p.row, p.value);
  });
  return cells;
}

/** The value in force on every row; null before the first Set. */
export function barValues(cells: BarCell[]): (number | null)[] {
  const out: (number | null)[] = [];
  let last: number | null = null;
  let lastRow = -1;
  cells.forEach((c, r) => {
    if (typeof c === 'number') { last = c; lastRow = r; }
    if (c !== 'slide' || last === null) { out.push(last); return; }
    let end = r;
    while (cells[end] === 'slide') end++;
    const target = cells[end];
    out.push(typeof target === 'number' ? last + ((target - last) * (r - lastRow)) / (end - lastRow) : last);
  });
  return out;
}

/** One Set per row from row A to row B, the value running evenly between them (a fast drag skips no row). */
export function paintBars(cells: BarCell[], rowA: number, valueA: number, rowB: number, valueB: number): BarCell[] {
  const next = cells.slice();
  const [from, to] = span(cells, rowA, rowB);
  for (let r = from; r <= to; r++) next[r] = clamp01(rowA === rowB ? valueB : valueA + ((valueB - valueA) * (r - rowA)) / (rowB - rowA));
  return next;
}

/** A straight ramp: Set on the first row, Slide on the rows between, Set on the last row. */
export function rampBars(cells: BarCell[], rowA: number, valueA: number, rowB: number, valueB: number): BarCell[] {
  const next = cells.slice();
  const [from, to] = span(cells, rowA, rowB);
  for (let r = from + 1; r < to; r++) next[r] = 'slide';
  next[rowA] = clamp01(valueA);
  next[rowB] = clamp01(valueB);
  return next;
}

/** No command on the rows; a slide run that lost the Set before or after it goes too. */
export function eraseBars(cells: BarCell[], rowA: number, rowB: number): BarCell[] {
  const next = cells.slice();
  const [from, to] = span(cells, rowA, rowB);
  for (let r = from; r <= to; r++) next[r] = null;
  for (let r = from - 1; next[r] === 'slide'; r--) next[r] = null;
  for (let r = to + 1; next[r] === 'slide'; r++) next[r] = null;
  return next;
}

/** The exact value as shown: percent, or left / centre / right for a two-sided lane. */
export function barReadout(value: number, twoSided?: boolean): string {
  const percent = Math.round(value * 100);
  if (!twoSided) return String(percent);
  return percent === 50 ? 'Centre' : percent < 50 ? `Left ${100 - percent * 2}` : `Right ${percent * 2 - 100}`;
}
