/**
 * Points of a lane as things to take hold of: which ones are selected, moving them together, and the smooth curve through
 * them. Pure functions; the Select tool of the bar editor (components/automation/useLanePoints.ts) uses them.
 */
import type { AutomationPoint } from '@typedefs/automation';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The rows of the points in the cells rowA .. rowB, whichever comes first. */
export function pointRowsBetween(points: readonly AutomationPoint[], rowA: number, rowB: number): Set<number> {
  const [from, to] = rowA <= rowB ? [rowA, rowB] : [rowB, rowA];
  return new Set(points.filter((p) => p.row >= from && p.row < to + 1).map((p) => p.row));
}

/**
 * Move the points on `rows` together. The group stops as one at the edge of the lane, so its shape stays; a point that
 * stood where one of them lands is replaced.
 */
export function movePoints(
  points: readonly AutomationPoint[], rows: ReadonlySet<number>, rowBy: number, valueBy: number, patternLength: number,
): { points: AutomationPoint[]; rows: Set<number> } {
  const held = points.filter((p) => rows.has(p.row));
  if (held.length === 0) return { points: [...points], rows: new Set() };
  const at = held.map((p) => p.row), values = held.map((p) => p.value);
  // `|| 0`: a whole number of rows, and never -0. A point past the last row holds the group where it is, not back.
  const down = Math.max(0, Math.floor(patternLength - 1 - Math.max(...at)));
  const dRow = clamp(Math.round(rowBy), -Math.floor(Math.min(...at)), down) || 0;
  const dValue = clamp(valueBy, -Math.min(...values), 1 - Math.max(...values));
  const moved = held.map((p) => ({ ...p, row: p.row + dRow, value: clamp(p.value + dValue, 0, 1) }));
  const landed = new Set(moved.map((p) => p.row));
  const rest = points.filter((p) => !rows.has(p.row) && !landed.has(p.row));
  return { points: [...rest, ...moved].sort((a, b) => a.row - b.row), rows: landed };
}

/** The points without handles, for a lane that goes back to straight or exponential. */
export const withoutHandles = (points: readonly AutomationPoint[]): AutomationPoint[] =>
  points.map(({ handleIn: _in, handleOut: _out, corner: _corner, ...p }) => p);

/**
 * Handles for a smooth curve through the points, as a Bezier lane plays it. The slope at a peak or a valley is flat and
 * elsewhere the harmonic mean of its two sides (Fritsch-Carlson), so the curve never swings past a point's value.
 */
export function smoothPoints(points: readonly AutomationPoint[]): AutomationPoint[] {
  const p = withoutHandles(points).sort((a, b) => a.row - b.row);
  const slope = (i: number) => (p[i + 1].value - p[i].value) / (p[i + 1].row - p[i].row);
  return p.map((point, i) => {
    const before = i > 0 ? slope(i - 1) : null, after = i < p.length - 1 ? slope(i) : null;
    const m = before === null || after === null ? before ?? after ?? 0 : before * after <= 0 ? 0 : 2 / (1 / before + 1 / after);
    const third = (rows: number) => ({ row: rows / 3, value: (m * rows) / 3 });
    return {
      ...point,
      ...(i > 0 ? { handleIn: third(p[i - 1].row - point.row) } : {}),
      ...(i < p.length - 1 ? { handleOut: third(p[i + 1].row - point.row) } : {}),
    };
  });
}

/** True when the handles are the ones smoothPoints gives: nobody bent them, so they may follow a moved point. */
export function isSmoothed(points: readonly AutomationPoint[]): boolean {
  const near = (a?: { row: number; value: number }, b?: { row: number; value: number }) =>
    (!a && !b) || (!!a && !!b && Math.abs(a.row - b.row) < 1e-6 && Math.abs(a.value - b.value) < 1e-6);
  const smooth = smoothPoints(points);
  return points.every((p, i) => near(p.handleIn, smooth[i].handleIn) && near(p.handleOut, smooth[i].handleOut));
}

export type HandleSide = 'in' | 'out';
export interface LanePosition { row: number; value: number }

const neighbour = (points: readonly AutomationPoint[], row: number, side: HandleSide): AutomationPoint | undefined =>
  side === 'in' ? points.filter((p) => p.row < row).at(-1) : points.find((p) => p.row > row);

/** Where the two handles of the point on `row` stand on the lane. One that was never set lies on the straight line to its neighbour. */
export function handlePositions(points: readonly AutomationPoint[], row: number): Partial<Record<HandleSide, LanePosition>> {
  const point = points.find((p) => p.row === row);
  const out: Partial<Record<HandleSide, LanePosition>> = {};
  if (!point) return out;
  for (const side of ['in', 'out'] as const) {
    const next = neighbour(points, row, side);
    if (!next) continue;
    const h = (side === 'in' ? point.handleIn : point.handleOut) ?? { row: (next.row - row) / 3, value: (next.value - point.value) / 3 };
    out[side] = { row: row + h.row, value: clamp(point.value + h.value, 0, 1) };
  }
  return out;
}

/**
 * The handles of the point on `row` after one is dragged to `to`. It stays on its own side, at least a row away (or it
 * would lie under its point) and no further than the neighbour. The other one turns with it unless the point is a corner.
 */
export function bendPoint(
  points: readonly AutomationPoint[], row: number, side: HandleSide, to: LanePosition,
): Pick<AutomationPoint, 'handleIn' | 'handleOut'> {
  const point = points.find((p) => p.row === row), next = neighbour(points, row, side);
  if (!point || !next) return {};
  const sign = side === 'in' ? -1 : 1, room = Math.abs(next.row - row);
  const held = { row: sign * clamp(sign * (to.row - row), Math.min(1, room), room), value: clamp(to.value, 0, 1) - point.value };
  const otherSide: HandleSide = side === 'in' ? 'out' : 'in';
  const other = handlePositions(points, row)[otherSide];
  const turned = other && !point.corner ? { row: other.row - row, value: (held.value * (other.row - row)) / held.row } : undefined;
  return side === 'in' ? { handleIn: held, ...(turned ? { handleOut: turned } : {}) } : { handleOut: held, ...(turned ? { handleIn: turned } : {}) };
}
