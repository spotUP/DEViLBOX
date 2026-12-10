/**
 * Sweep templates for automation lanes (plan master-fx-automation-lanes 5.3/5.4).
 *
 * A template is a shape s(t) in 0..1 over the range position t in 0..1. The
 * lane value is from + s * (to - from) in the lane's normalized 0..1 space, so
 * log-scaled parameters (frequency) sweep evenly in pitch.
 */

import type { AutomationPoint } from '@typedefs/automation';
import { useAutomationStore } from '@stores/useAutomationStore';
import { useHistoryStore } from '@stores/useHistoryStore';

export const SWEEP_TEMPLATES = [
  'Rise', 'Fall', 'Build', 'Drop', 'Build And Drop',
  'Wobble', 'Triangle', 'Gate', 'Steps', 'Random Steps', 'Hold',
] as const;
export type SweepTemplate = typeof SWEEP_TEMPLATES[number];

/** Templates whose shape repeats per cycle. */
export const CYCLIC_TEMPLATES: ReadonlySet<SweepTemplate> = new Set(['Wobble', 'Triangle', 'Gate', 'Steps', 'Random Steps']);

/** Deterministic hash so Random Steps gives the same steps for the same range. */
function stepNoise(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Shape value 0..1 at range position t (0..1). */
export function sweepShape(template: SweepTemplate, t: number, cycles: number): number {
  const c = t * cycles;
  const phase = c - Math.floor(c);
  switch (template) {
    case 'Rise': return (Math.pow(10, t) - 1) / 9;
    case 'Fall': return 1 - (Math.pow(10, t) - 1) / 9;
    case 'Build': return t < 0.75 ? 0.5 * (t / 0.75) : 0.5 + 0.5 * Math.pow((t - 0.75) / 0.25, 2);
    case 'Drop': return t < 1 / 16 ? 0 : Math.sqrt((t - 1 / 16) / (15 / 16));
    case 'Build And Drop': return t >= 1 ? 0 : (t < 0.75 ? 0.5 * (t / 0.75) : 0.5 + 0.5 * Math.pow((t - 0.75) / 0.25, 2));
    case 'Wobble': return 0.5 - 0.5 * Math.cos(2 * Math.PI * c);
    case 'Triangle': return phase < 0.5 ? phase * 2 : 2 - phase * 2;
    case 'Gate': return phase < 0.5 ? 1 : 0;
    case 'Steps': return Math.min(3, Math.floor(phase * 4)) / 3;
    case 'Random Steps': return stepNoise(Math.floor(c * 4));
    case 'Hold': return 0;
  }
}

/** One point per row over `rows` rows, values already mapped to from..to. */
export function buildSweepPoints(
  template: SweepTemplate, rows: number, from: number, to: number, cycles: number,
): number[] {
  const out: number[] = [];
  for (let r = 0; r < rows; r++) {
    // Cyclic shapes tile per row (r / rows) so N cycles fill the range exactly;
    // one-shot shapes end on t = 1 at the last row (Build And Drop snaps back there).
    const t = CYCLIC_TEMPLATES.has(template) ? r / rows : (rows <= 1 ? 1 : r / (rows - 1));
    const s = sweepShape(template, t, cycles);
    out.push(Math.max(0, Math.min(1, from + s * (to - from))));
  }
  return out;
}

export interface SweepSegment { patternId: string; rowStart: number; rowEnd: number }

/**
 * Write a sweep over consecutive pattern segments on the Global lane (-1).
 * Points inside each segment are replaced, points outside are kept, values are
 * continuous across segment boundaries. With returnToStart a point holding
 * `from` goes on the row after the range (when it is inside the last pattern).
 */
export function insertShapeOverRange(
  parameter: string, segments: SweepSegment[], template: SweepTemplate,
  from: number, to: number, cycles: number, returnToStart: boolean,
  patternLength: (patternId: string) => number,
): void {
  const total = segments.reduce((n, s) => n + s.rowEnd - s.rowStart + 1, 0);
  if (total <= 0) return;
  const values = buildSweepPoints(template, total, from, to, cycles);
  const store = useAutomationStore.getState;
  const before = store().curves;
  let offset = 0;
  segments.forEach((seg, i) => {
    let curve = store().curves.find((c) => c.patternId === seg.patternId && c.channelIndex === -1 && c.parameter === parameter);
    if (!curve) {
      const id = store().addGlobalCurve(seg.patternId, parameter);
      curve = store().curves.find((c) => c.id === id);
      if (!curve) return;
    }
    const kept = curve.points.filter((p) => p.row < seg.rowStart || p.row > seg.rowEnd);
    const added: AutomationPoint[] = [];
    for (let r = seg.rowStart; r <= seg.rowEnd; r++) added.push({ row: r, value: values[offset + r - seg.rowStart] });
    offset += seg.rowEnd - seg.rowStart + 1;
    const last = i === segments.length - 1;
    if (last && returnToStart && seg.rowEnd + 1 < patternLength(seg.patternId)) {
      const after = seg.rowEnd + 1;
      const idx = kept.findIndex((p) => p.row === after);
      if (idx >= 0) kept[idx] = { row: after, value: from };
      else added.push({ row: after, value: from });
    }
    const points = [...kept, ...added].sort((a, b) => a.row - b.row);
    store().updateCurve(curve.id, { points, enabled: true });
    // Thin the per-row points; keeps the shape within 0.5 % and the lane readable.
    store().thinCurve(curve.id, 0.005);
  });
  // The whole insert, every pattern it touched, is one undo step.
  if (store().curves !== before) useHistoryStore.getState().pushCurvesAction(`Insert ${template} Sweep`, before, store().curves);
}
