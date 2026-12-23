/**
 * Drawing geometry for a vertical automation lane (row runs down, value runs
 * across). Drawing only: playback still reads interpolateAutomationValue.
 *
 * The lane used to be sampled at whole rows and joined with straight lines.
 * Points recorded between rows (every live ride and every trigger spike) then
 * sat beside the line as dots with no curve through them, and the line was a
 * chain of sharp corners (2026-12-06). This draws through the points
 * themselves, smoothed with a monotone cubic so a segment never swings past
 * its two end values and so never leaves 0..1.
 */
import { interpolateAutomationValue, type AutomationPoint, type AutomationMode } from '@typedefs/automation';

/** Samples per row the path is drawn with. Eight keeps a 16 px row smooth. */
export const LANE_SAMPLES_PER_ROW = 8;

/**
 * The lane's value at any row: monotone cubic (Fritsch-Carlson) through the
 * points in curve mode, held value in steps mode, flat outside the points.
 * Null when there are no points.
 */
export function makeLaneEvaluator(
  points: readonly AutomationPoint[],
  mode: AutomationMode = 'curve',
): (row: number) => number | null {
  const n = points.length;
  if (n === 0) return () => null;
  // A Bezier lane is drawn with the function that plays and exports it: the handles are the shape.
  if (mode === 'bezier') {
    const sorted = [...points];
    return (row) => interpolateAutomationValue(sorted, row, 'linear', 'bezier');
  }
  const xs = points.map(p => p.row);
  const ys = points.map(p => p.value);

  const segmentAt = (row: number): number => {
    let i = 0;
    while (i < n - 2 && xs[i + 1] <= row) i++;
    return i;
  };

  if (mode === 'steps' || n === 1) {
    return (row) => {
      if (row < xs[0]) return ys[0];
      let v = ys[0];
      for (let i = 0; i < n && xs[i] <= row; i++) v = ys[i];
      return v;
    };
  }

  // Tangents: zero at a local peak or valley, harmonic mean of the two slopes
  // elsewhere. That is the whole no-overshoot guarantee.
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = xs[i + 1] - xs[i];
    d.push(h > 0 ? (ys[i + 1] - ys[i]) / h : 0);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  }

  return (row) => {
    if (row <= xs[0]) return ys[0];
    if (row >= xs[n - 1]) return ys[n - 1];
    const i = segmentAt(row);
    const h = xs[i + 1] - xs[i];
    if (h <= 0) return ys[i + 1];
    const t = (row - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i]
      + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1]
      + (t3 - t2) * h * m[i + 1];
  };
}

/** A fixed grid of rows across the pattern, the same for any curve of that length. */
export function laneGridRows(patternLength: number): number[] {
  const rows: number[] = [];
  const steps = patternLength * LANE_SAMPLES_PER_ROW;
  for (let k = 0; k <= steps; k++) rows.push(k / LANE_SAMPLES_PER_ROW);
  return rows;
}

/**
 * The grid plus every point row inside the pattern, so the drawn line passes
 * through each dot exactly and a spike narrower than a sample still shows.
 * A step lane also gets a sample just before each point, so it draws a step.
 */
export function laneSampleRows(
  points: readonly AutomationPoint[],
  patternLength: number,
  mode: AutomationMode = 'curve',
): number[] {
  const set = new Set(laneGridRows(patternLength));
  for (const p of points) {
    if (p.row < 0 || p.row > patternLength) continue;
    set.add(p.row);
    if (mode === 'steps' && p.row > 0) set.add(p.row - 1e-3);
  }
  return [...set].sort((a, b) => a - b);
}

export interface LanePathD {
  line: string;
  fill: string;
}

/**
 * SVG path data for a lane. `xs[i]` is the drawn x of `rows[i]`. The line runs
 * from the top edge to the bottom edge so neighbouring patterns join up; the
 * fill closes it against the left edge.
 */
export function lanePathD(
  rows: readonly number[],
  xs: readonly number[],
  rowHeight: number,
  height: number,
): LanePathD {
  if (rows.length === 0) return { line: '', fill: '' };
  const half = rowHeight / 2;
  const pts: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const y = Math.min(height, rows[i] * rowHeight + half);
    pts.push(`${xs[i].toFixed(2)} ${y.toFixed(2)}`);
  }
  const first = xs[0].toFixed(2);
  const last = xs[xs.length - 1].toFixed(2);
  const line = `M ${first} 0 L ${pts.join(' L ')} L ${last} ${height}`;
  const fill = `M 0 0 L 0 ${height} L ${last} ${height} L ${[...pts].reverse().join(' L ')} L ${first} 0 Z`;
  return { line, fill };
}

/** Samples per row of the lane drawn behind the notes (pattern grid renderers). */
export const LANE_SAMPLES_PER_CELL = 4;

/** A point spread this small is one held value, a knob position and not a movement. */
const LANE_HELD_RANGE = 0.001;

export interface LaneSamples {
  /** True when every point holds one value: a straight line at `value`, drawn only away from rest (laneSnapshot.ts). */
  held: boolean;
  /** The held value; for a moving lane the value at row 0. */
  value: number;
  /** Largest point value minus smallest. */
  range: number;
  /**
   * LANE_SAMPLES_PER_CELL values per row, 0..1. A row's value sits at the middle of its cell, so
   * the samples of row r are taken at r - 3/8, r - 1/8, r + 1/8 and r + 3/8: the middles of the
   * four slices of that cell. Empty for a held lane.
   */
  samples: Float32Array;
}

const NO_SAMPLES = new Float32Array(0);

/** One lane of one pattern as data. Null when the lane has no points. */
export function sampleLane(
  points: readonly AutomationPoint[],
  patternLength: number,
  mode: AutomationMode = 'curve',
): LaneSamples | null {
  if (points.length === 0) return null;
  let min = points[0].value;
  let max = min;
  for (const p of points) { if (p.value < min) min = p.value; if (p.value > max) max = p.value; }
  const range = max - min;
  const at = makeLaneEvaluator(points, mode);
  if (range <= LANE_HELD_RANGE) return { held: true, value: points[0].value, range, samples: NO_SAMPLES };
  const n = LANE_SAMPLES_PER_CELL;
  const samples = new Float32Array(Math.max(0, patternLength) * n);
  for (let k = 0; k < samples.length; k++) {
    samples[k] = Math.min(1, Math.max(0, at((k + 0.5) / n - 0.5) ?? 0));
  }
  return { held: false, value: at(0) ?? 0, range, samples };
}
