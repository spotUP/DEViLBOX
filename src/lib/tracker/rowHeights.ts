/**
 * Rows on a time axis: a column whose rows do not all last one row unit (TFMX, where a command can wait less or
 * more than the column's usual wait) places every row at its exact tick, so the column scrolls at one speed in
 * pixels per tick for the whole song.
 *
 * `tops` (ChannelData.rowTops) holds, in row units, where each row starts and, as its last entry, where the last
 * row ends: tops[row] = start tick / the column's row unit. A row unit is one normal row height. A column whose
 * rows all last one unit has no `tops` (undefined), and every function here is then the identity on row numbers,
 * which is what all other formats draw with.
 *
 * Text is always drawn at full height at the row's true top; it is never squeezed (owner 2026-12-20). A row that
 * starts less than one unit after the text before it would lie on that text, so it goes to the next text column
 * of its channel (`placeTextLanes`, ChannelData.rowLanes): the channel is as many text columns wide as its
 * fullest spot in the whole song needs (ChannelData.textLanes), the same width for the whole song. A text column
 * is only as wide as the effect columns its own rows use (ChannelData.laneEffectCols, `textLaneLeft`).
 */

/**
 * The text column (lane) of every row of one grid column, over the whole song. `steps` are the column's patterns
 * in pattern order: `ticks` the start tick of each row from the step's start (ascending), `end` the step's length
 * in ticks. A row takes the first lane whose last text ends at or before the row's tick: a text is `unit` ticks
 * high. Patterns are drawn one after the other in pattern order and the last is followed by the first, so lanes
 * are placed on one running tick count and the last rows also keep clear of the first rows.
 * The rows are all the function knows of a column, so what a column stands for (a voice, a track) is the
 * caller's choice. `emptyFirst`: the step's first row holds no command, only dashes (the row that starts the
 * column's time). It never makes a text column nor moves a command to one: it takes a lane that is free there,
 * or lane -1, which is not drawn. Returns the lane of each row per step, and the lane count (at least 1).
 */
export function placeTextLanes(steps: readonly { ticks: readonly number[]; end: number; emptyFirst?: boolean }[], unit: number): { lanes: number[][]; count: number } {
  const last: number[] = [];  // per lane: running tick of its last text
  const first: number[] = []; // per lane: running tick of its first text
  const total = steps.reduce((sum, step) => sum + step.end, 0);
  const placed: number[][] = [[]]; // per lane: running tick of every text
  let start = 0;
  const lanes = steps.map((step) => {
    const of = step.ticks.map((tick, row) => {
      if (row === 0 && step.emptyFirst) return -1;
      const at = start + tick;
      let lane = 0;
      while (lane < last.length && (last[lane] + unit > at || at + unit > first[lane] + total)) lane++;
      if (lane === last.length) first.push(at);
      last[lane] = at;
      (placed[lane] ??= []).push(at);
      return lane;
    });
    start += step.end;
    return of;
  });
  start = 0;
  steps.forEach((step, s) => {
    const at = start + (step.ticks[0] ?? 0);
    if (step.emptyFirst && step.ticks.length) {
      lanes[s][0] = placed.findIndex((texts) => texts.every((t) => Math.abs(t - at) >= unit && total - Math.abs(t - at) >= unit));
      if (lanes[s][0] >= 0) placed[lanes[s][0]].push(at);
    }
    start += step.end;
  });
  return { lanes, count: Math.max(1, last.length) };
}

/** Clear space between two text columns of one channel, in px at scale 1. */
export const TEXT_LANE_GAP = 20;

/** Content width of text column `lane`: the cell's `content` width less the effect columns the lane does not draw. */
function textLaneContent(lane: number, laneEffectCols: readonly number[] | undefined, effectCols: number, content: number, effectCellW: number): number {
  return content - (effectCols - (laneEffectCols?.[lane] ?? effectCols)) * effectCellW;
}

/**
 * Width of a channel's text columns side by side, without the channel's own padding. A text column is as wide as
 * what it holds: `laneEffectCols` (ChannelData.laneEffectCols) is the effect columns each one draws, `content` the
 * width of a cell with all `effectCols` effect columns, `effectCellW` the width of one effect column. Without
 * `laneEffectCols` every text column is a whole cell.
 */
export function textLanesWidth(lanes: number, laneEffectCols: readonly number[] | undefined, effectCols: number, content: number, effectCellW: number): number {
  let width = (lanes - 1) * TEXT_LANE_GAP;
  for (let lane = 0; lane < lanes; lane++) width += textLaneContent(lane, laneEffectCols, effectCols, content, effectCellW);
  return width;
}

/**
 * Left edge of text column `lane` from the channel's left edge, in a channel `channelWidth` wide; `lane` = `lanes`
 * gives the right edge. The channel's width (padding and stretch included) is shared out in proportion to what
 * each text column holds, so the pattern view, the caret and the pointer all place a text column the same way.
 */
export function textLaneLeft(lane: number, lanes: number, laneEffectCols: readonly number[] | undefined, effectCols: number, content: number, effectCellW: number, channelWidth: number): number {
  let before = 0;
  let all = 0;
  for (let l = 0; l < lanes; l++) {
    const weight = textLaneContent(l, laneEffectCols, effectCols, content, effectCellW) + TEXT_LANE_GAP;
    if (l < lane) before += weight;
    all += weight;
  }
  return all > 0 ? channelWidth * before / all : 0;
}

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

/** Rows a column takes in row units: where its last own row ends. `rows` is its own row count. */
export function rowsHeight(tops: readonly number[] | undefined, rows: number): number {
  return tops ? tops[tops.length - 1] : rows;
}

/** Top of `row` in row units: its exact tick. Rows past the column's own rows (padding) go on one unit apart. */
export function rowTop(tops: readonly number[] | undefined, row: number): number {
  if (!tops) return row;
  const n = tops.length - 1;
  if (row >= n) return tops[n] + row - n;
  return row < 0 ? row : tops[row];
}

/**
 * The row whose text is at `units` (row units from the column's top): the inverse of rowTop. A text is one unit
 * high from its row's top. With `lanes` (ChannelData.rowLanes) and the `lane` pointed at, the row of that lane
 * whose text holds `units`; with none there, or without lanes, the last row that starts at or above `units`.
 */
export function rowAtUnits(tops: readonly number[] | undefined, units: number, lanes?: readonly number[], lane = 0): number {
  if (!tops) return Math.floor(units);
  const n = tops.length - 1;
  if (units < 0) return Math.floor(units);
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= units) lo = mid; else hi = mid - 1;
  }
  if (lanes) for (let r = lo; r >= 0 && tops[r] > units - 1; r--) if ((lanes[r] ?? 0) === lane && tops[r] <= units) return r;
  if (units >= tops[n]) return n + Math.floor(units - tops[n]);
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
