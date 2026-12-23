/**
 * Automation lanes behind the note text: the rectangles of one cell of one channel, shared by the
 * WebGL renderer and the Canvas2D fallback so both draw the same picture. The channel width is the
 * value scale (left edge 0, right edge the maximum). The chosen lane is a soft fill with an edge
 * line; the other lanes are thin lines, straight for a lane held away from its resting value. A lane
 * held at rest never reaches here (laneSnapshot.ts).
 */
import type { ChannelLanesSnapshot, LaneSnapshot, TrackerLanesSnapshot } from './worker-types';

/** Fill of the chosen lane: weak enough that note text over it keeps its contrast in every theme. */
export const LANE_FILL_ALPHA = 0.13;
/** Edge line of the chosen lane. */
export const LANE_EDGE_ALPHA = 0.45;
/** Line of every other drawn lane. */
export const LANE_HAIRLINE_ALPHA = 0.22;
/** Note text of a channel whose lane is being edited. */
export const LANE_EDIT_TEXT_ALPHA = 0.35;
/** The value scale stops this far inside the channel's edges, clear of the separators. */
export const LANE_INSET = 4;

const SLICES = 4; // LANE_SAMPLES_PER_CELL of lanePath.ts

export type LaneRectSink = (x: number, y: number, w: number, h: number, lane: LaneSnapshot, alpha: number) => void;

function laneRects(
  lane: LaneSnapshot, row: number, x0: number, span: number, y: number, h: number,
  fillAlpha: number, lineAlpha: number, sink: LaneRectSink,
): void {
  const s = lane.samples;
  const k = row * SLICES;
  if (k < 0 || k + SLICES > s.length) return;
  const next = k + SLICES < s.length ? s[k + SLICES] : s[k + SLICES - 1];
  let min = next;
  let max = next;
  for (let j = 0; j < SLICES; j++) { const v = s[k + j]; if (v < min) min = v; if (v > max) max = v; }
  // A row the lane does not move across by half a pixel is one rectangle, not four.
  if ((max - min) * span < 0.5) {
    const xv = s[k] * span;
    if (fillAlpha > 0) sink(x0, y, xv, h, lane, fillAlpha);
    sink(x0 + xv, y, 1, h, lane, lineAlpha);
    return;
  }
  for (let j = 0; j < SLICES; j++) {
    const xa = s[k + j] * span;
    const xb = (j < SLICES - 1 ? s[k + j + 1] : next) * span;
    const y0 = y + Math.round(j * h / SLICES);
    const hj = y + Math.round((j + 1) * h / SLICES) - y0;
    if (fillAlpha > 0) sink(x0, y0, xa, hj, lane, fillAlpha);
    // The line runs to the next slice's value, so a steep lane stays one unbroken line.
    sink(x0 + Math.min(xa, xb), y0, Math.max(1, Math.abs(xb - xa)), hj, lane, lineAlpha);
  }
}

/**
 * Whether channel `ch` shows lanes: its ground is then neutral (no channel colour, accent or part
 * tint), so the lane colours are the only colour behind the notes. The channel header keeps its colour.
 */
export const drawsLanes = (
  lanes: TrackerLanesSnapshot | null | undefined, patternId: string, ch: number,
  channel: { collapsed?: boolean; rowTops?: number[] } | undefined,
): boolean => !!lanes?.[patternId]?.[ch] && !channel?.collapsed && !channel?.rowTops;

/**
 * Rectangles of the lanes of `row` in a channel at x..x+w, cell top y, height h. `alpha` is the
 * cell's own strength (ghost rows, muted channel). At most 8 for the chosen lane and 4 per other
 * lane; 2 and 1 on a row the lane does not move across.
 */
export function laneCellRects(
  lanes: ChannelLanesSnapshot, row: number, x: number, y: number, w: number, h: number, alpha: number, sink: LaneRectSink,
): void {
  const span = w - 2 * LANE_INSET - 1;
  if (span <= 0) return;
  const x0 = x + LANE_INSET;
  const line = (l: LaneSnapshot, rest: number) => (l.parameter === lanes.strong ? alpha : rest * alpha);
  if (!lanes.dimText) for (const l of lanes.others) laneRects(l, row, x0, span, y, h, 0, line(l, LANE_HAIRLINE_ALPHA), sink);
  if (lanes.chosen) laneRects(lanes.chosen, row, x0, span, y, h, LANE_FILL_ALPHA * alpha, line(lanes.chosen, LANE_EDGE_ALPHA), sink);
}
