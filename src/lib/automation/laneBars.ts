/**
 * Lanes as bars, one per pattern row (look E, thoughts/shared/plans/2026-12-22-automation-lanes-look.md section 9).
 *
 * Top half: the real lanes. Their data stays what it is, points on a curve: the bars are read from
 * the points with makeLaneEvaluator and never written back, so an untouched lane plays as before.
 * Paint, Ramp and Erase write points on the rows they touch and nowhere else.
 *
 * Bottom half: cells of the draft page (components/drafts/LaneBarsLook.tsx), in the stored form of
 * thoughts/shared/plans/2026-12-27-automation-lanes-as-effect-commands.md section 3: a number is a
 * Set (0 to 1), 'slide' moves towards the next Set, null is no command (the last value holds).
 * A slide run always has a Set directly before and after it.
 */
import type { AutomationCurve, AutomationMode, AutomationPoint } from '@typedefs/automation';
import { BAR_HELD, BAR_SET, BAR_SLIDE } from '@engine/renderer/laneRects';
import { makeLaneEvaluator } from './lanePath';

/** A value change this small between two points is a hold, not a move. */
const MOVES = 0.0005;

/** Parameters of the lanes of a channel across the whole song, in curve order: one stripe each, the same in every pattern. */
export function stripeParameters(curves: readonly AutomationCurve[], channelIndex: number, fromCells?: boolean): string[] {
  const out: string[] = [];
  for (const c of curves) if (c.channelIndex === channelIndex && (fromCells === undefined || fromCells === !!c.fromCells) && !out.includes(c.parameter)) out.push(c.parameter);
  return out;
}

type CountedLanes = 'all' | 'cells' | 'stored';
const counted: Record<CountedLanes, { of: readonly AutomationCurve[] | null; counts: number[] }> = {
  all: { of: null, counts: [] }, cells: { of: null, counts: [] }, stored: { of: null, counts: [] },
};
/** `which`: every lane, only the lanes that are a view of cells (`fromCells`, the knob bars of Amiga Hybrid), or only the stored ones. */
export function stripeCounts(curves: readonly AutomationCurve[], which: CountedLanes = 'all'): number[] {
  const cache = counted[which];
  if (curves === cache.of) return cache.counts;
  const seen = new Set<string>();
  const next: number[] = [];
  for (const c of curves) {
    const key = `${c.channelIndex}/${c.parameter}`;
    if (c.channelIndex < 0 || seen.has(key) || (which !== 'all' && (which === 'cells') !== !!c.fromCells)) continue;
    seen.add(key);
    next[c.channelIndex] = (next[c.channelIndex] ?? 0) + 1;
  }
  // A point edit makes a new curve list with the same counts: keep the old array so the layout is not rebuilt.
  if (next.length !== cache.counts.length || next.some((n, i) => n !== cache.counts[i])) cache.counts = next;
  cache.of = curves;
  return cache.counts;
}

/** The bars of a lane: its value on every row, and whether the row holds a point, lies in a move between two, or holds. */
export function laneBarData(points: readonly AutomationPoint[], mode: AutomationMode | undefined, patternLength: number): { bars: Float32Array; kinds: Uint8Array } {
  const at = makeLaneEvaluator(points, mode);
  const bars = new Float32Array(patternLength);
  const kinds = new Uint8Array(patternLength).fill(BAR_HELD);
  for (let r = 0; r < patternLength; r++) bars[r] = Math.min(1, Math.max(0, at(r) ?? 0));
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const next = points[i + 1];
    if (next && mode !== 'steps' && Math.abs(next.value - p.value) > MOVES) {
      for (let r = Math.floor(p.row) + 1; r < next.row && r < patternLength; r++) if (r >= 0) kinds[r] = BAR_SLIDE;
    }
    if (Number.isInteger(p.row) && p.row >= 0 && p.row < patternLength) kinds[p.row] = BAR_SET;
  }
  return { bars, kinds };
}

/** The bars of a cell column that holds values 0..max (the macro columns): a value is a Set, a row without one shows the last value as held. */
export function cellBarData(values: readonly (number | null | undefined)[], max: number): { bars: Float32Array; kinds: Uint8Array } {
  const bars = new Float32Array(values.length);
  const kinds = new Uint8Array(values.length).fill(BAR_HELD);
  let last = 0;
  values.forEach((v, r) => {
    if (v !== null && v !== undefined) { last = clamp01(v / max); kinds[r] = BAR_SET; }
    bars[r] = last;
  });
  return { bars, kinds };
}

/** Ramp: a point on the first and the last row and none between; a lane in steps gets one point per row. */
export function rampPoints(points: readonly AutomationPoint[], rowA: number, valueA: number, rowB: number, valueB: number, steps = false): AutomationPoint[] {
  const [from, to] = rowA <= rowB ? [rowA, rowB] : [rowB, rowA];
  const value = (r: number) => clamp01(rowA === rowB ? valueB : valueA + ((valueB - valueA) * (r - rowA)) / (rowB - rowA));
  const out = points.filter((p) => p.row < from || p.row >= to + 1);
  for (let r = from; r <= to; r++) if (steps || r === from || r === to) out.push({ row: r, value: value(r) });
  return out.sort((a, b) => a.row - b.row);
}

/** Erase: no point on the rows (the cells row .. row + 1). */
export function erasePoints(points: readonly AutomationPoint[], rowA: number, rowB: number): AutomationPoint[] {
  const [from, to] = rowA <= rowB ? [rowA, rowB] : [rowB, rowA];
  return points.filter((p) => p.row < from || p.row >= to + 1);
}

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
