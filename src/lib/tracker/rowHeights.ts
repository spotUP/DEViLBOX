/**
 * Rows of unequal height: a column whose rows do not all last one row unit (TFMX, where a command can wait less
 * or more than the column's usual wait) is drawn with every row as high as it is long, so the column scrolls at
 * one speed in pixels per tick for the whole song.
 *
 * `tops` (ChannelData.rowTops) holds, in row units, where each row starts and, as its last entry, where the last
 * row ends: tops[row] = start tick / the column's row unit. A row unit is one normal row height. A column whose
 * rows all last one unit has no `tops` (undefined), and every function here is then the identity on row numbers,
 * which is what all other formats draw with.
 *
 * Two positions per row:
 *  - the true top (`tops`), which the play position runs through, exactly in step with the replayer's ticks;
 *  - the drawn top (`drawnRowTops`), where the text is placed. It is the true top, except that a row is never
 *    drawn lower than MIN_ROW_HEIGHT: a shorter row (down to a row of no length, a command that takes no time)
 *    takes the missing height from the end of the rows before it, so its text never lies on the next row's.
 */

/** The least height a row is drawn at, in row units; text is squeezed to this height at most. */
export const MIN_ROW_HEIGHT = 0.5;

/** `tops` of a column from its rows' start ticks, the tick its last row ends at and its row unit; undefined when every row lasts one unit. */
export function rowTopsFromTicks(ticks: readonly number[], end: number, unit: number): number[] | undefined {
  const n = ticks.length;
  if (unit <= 0 || n === 0) return undefined;
  let uniform = end === n * unit;
  for (let r = 0; uniform && r < n; r++) uniform = ticks[r] === r * unit;
  if (uniform) return undefined;
  const tops = ticks.map((t) => t / unit);
  tops.push(Math.max(end, ticks[n - 1]) / unit);
  return tops;
}

const drawnCache = new WeakMap<readonly number[], number[]>();

/** Where each row is drawn (see the file comment), built once per `tops` array. */
export function drawnRowTops(tops: readonly number[]): number[] {
  let drawn = drawnCache.get(tops);
  if (!drawn) {
    drawn = tops.slice();
    const n = drawn.length - 1;
    for (let r = n - 1; r >= 0; r--) drawn[r] = Math.min(drawn[r], drawn[r + 1] - MIN_ROW_HEIGHT);
    if (drawn[0] < tops[0]) {
      // Short rows at the column's top have no rows before them: they take the height from the rows after them.
      const least = Math.min(MIN_ROW_HEIGHT, (tops[n] - tops[0]) / n);
      drawn[0] = tops[0];
      for (let r = 1; r < n; r++) drawn[r] = Math.max(drawn[r], drawn[r - 1] + least);
    }
    drawnCache.set(tops, drawn);
  }
  return drawn;
}

/** Rows a column takes in row units: where its last own row ends. `rows` is its own row count. */
export function rowsHeight(tops: readonly number[] | undefined, rows: number): number {
  return tops ? tops[tops.length - 1] : rows;
}

/** Drawn top of `row` in row units. Rows past the column's own rows (padding) go on one unit apart. */
export function rowTop(tops: readonly number[] | undefined, row: number): number {
  if (!tops) return row;
  const n = tops.length - 1;
  if (row >= n) return tops[n] + row - n;
  return row < 0 ? row : drawnRowTops(tops)[row];
}

/** Drawn height of `row` in row units. */
export function rowHeight(tops: readonly number[] | undefined, row: number): number {
  return tops ? rowTop(tops, row + 1) - rowTop(tops, row) : 1;
}

/** The row drawn at `units` (row units from the column's top): the inverse of rowTop, by binary search. */
export function rowAtUnits(tops: readonly number[] | undefined, units: number): number {
  if (!tops) return Math.floor(units);
  const n = tops.length - 1;
  if (units < 0) return Math.floor(units);
  if (units >= tops[n]) return n + Math.floor(units - tops[n]);
  const drawn = drawnRowTops(tops);
  // The last row whose drawn top is at or above `units`; rows of no drawn height are passed over.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (drawn[mid] <= units) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Play position in row units of a fractional row (rowAtChannelTick): linear in the replayer's ticks. */
export function unitsAtRow(tops: readonly number[] | undefined, row: number): number {
  if (!tops || row < 0) return row;
  const n = tops.length - 1;
  if (row >= n) return tops[n] + row - n;
  const whole = Math.floor(row);
  return tops[whole] + (row - whole) * (tops[whole + 1] - tops[whole]);
}

/** The fractional row at play position `units`: the inverse of unitsAtRow. A row of no length is passed at once. */
export function rowAtPlayUnits(tops: readonly number[] | undefined, units: number): number {
  if (!tops || units < 0) return units;
  const n = tops.length - 1;
  if (units >= tops[n]) return n + units - tops[n];
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= units) lo = mid; else hi = mid - 1;
  }
  const span = tops[lo + 1] - tops[lo];
  return span > 0 ? lo + (units - tops[lo]) / span : lo;
}
