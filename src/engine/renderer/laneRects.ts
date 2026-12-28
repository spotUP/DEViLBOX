/**
 * Automation lanes of the pattern grid. A channel's lanes are stripes of bars at its right edge
 * (look E, thoughts/shared/plans/2026-12-22-automation-lanes-look.md section 9); the song lane is
 * still drawn behind its own column as below: the rectangles of one cell of one channel, shared by the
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

/** A closed lane: a stripe of one bar per row, this wide at pattern scale 1. Seven fill the old 56 pixel slot. */
export const LANE_STRIPE_W = 8;
/** The one open lane: wide enough to paint in. It lies over what is to its right. */
export const LANE_OPEN_W = 24;
/** What a row of a lane holds: nothing (the last value holds), a move towards the next point, a point. */
export const BAR_HELD = 0;
export const BAR_SLIDE = 1;
export const BAR_SET = 2;

/**
 * One bar of a lane `width` wide in a row `rowH` high, the same for the closed stripe, the open
 * lane and the draft page: a point is a full bar, a slide a thinner and paler one, a held value a pale one.
 */
export function laneBarRect(value: number, kind: number, width: number, rowH: number): { x: number; y: number; w: number; h: number; alpha: number } {
  const thin = kind === BAR_SLIDE ? Math.min(4, Math.floor((rowH - 2) / 2)) : 1;
  return {
    x: 1, y: thin, w: Math.max(1, value * (width - 2)), h: Math.max(1, rowH - 2 * thin),
    alpha: kind === BAR_SET ? 0.85 : kind === BAR_SLIDE ? 0.5 : 0.16,
  };
}

/** Width the stripes of a channel take at its right edge (pattern scale 1); the note text is centred in the rest. */
export const laneStripeReserve = (
  lanes: ChannelLanesSnapshot | null | undefined, channel: { collapsed?: boolean; rowTops?: number[]; textLanes?: number } | undefined,
): number => (lanes?.stripes && stripedChannel(channel) ? lanes.stripes.length * LANE_STRIPE_W : 0);

/** A channel that can hold stripes. shortcut: none in a collapsed channel or one with rows of unequal height or several text columns. */
export const stripedChannel = (channel: { collapsed?: boolean; rowTops?: number[]; textLanes?: number } | undefined): boolean =>
  !channel?.collapsed && !channel?.rowTops && (channel?.textLanes ?? 1) <= 1;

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
): boolean => {
  // Stripes lie beside the notes, not behind them: that channel keeps its colour and accent.
  const entry = lanes?.[patternId]?.[ch];
  return !!entry && !entry.stripes && !channel?.collapsed && !channel?.rowTops;
};

/**
 * Rectangles of the lanes of `row` in a channel at x..x+w, cell top y, height h. `alpha` is the
 * cell's own strength (ghost rows, muted channel). At most 8 for the chosen lane and 4 per other
 * lane; 2 and 1 on a row the lane does not move across.
 */
export function laneCellRects(
  lanes: ChannelLanesSnapshot, row: number, x: number, y: number, w: number, h: number, alpha: number, sink: LaneRectSink,
): void {
  if (lanes.stripes) {
    // Stripes of bars at the channel's right edge; the lane under the pointer at full strength.
    const left = x + w - lanes.stripes.length * LANE_STRIPE_W;
    lanes.stripes.forEach((l, i) => {
      if (!l?.bars || !l.kinds || row < 0 || row >= l.bars.length) return;
      const b = laneBarRect(l.bars[row], l.kinds[row], LANE_STRIPE_W, h);
      sink(left + i * LANE_STRIPE_W + b.x, y + b.y, b.w, b.h, l, (l.parameter === lanes.strong ? 1 : b.alpha) * alpha);
    });
    return;
  }
  const span = w - 2 * LANE_INSET - 1;
  if (span <= 0) return;
  const x0 = x + LANE_INSET;
  const line = (l: LaneSnapshot, rest: number) => (l.parameter === lanes.strong ? alpha : rest * alpha);
  if (!lanes.dimText) for (const l of lanes.others) laneRects(l, row, x0, span, y, h, 0, line(l, LANE_HAIRLINE_ALPHA), sink);
  if (lanes.chosen) laneRects(lanes.chosen, row, x0, span, y, h, LANE_FILL_ALPHA * alpha, line(lanes.chosen, LANE_EDGE_ALPHA), sink);
}
