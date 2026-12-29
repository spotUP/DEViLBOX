/**
 * Automation lanes of the pattern grid: bars, one per row, in both renderers (WebGL and the
 * Canvas2D fallback draw the same rectangles). A channel's lanes are stripes of bars at its right
 * edge (look E, thoughts/shared/plans/2026-12-22-automation-lanes-look.md section 9); the song lane
 * is bars over its own column, the chosen lane in front of the paler other lanes. The width of a
 * stripe or column is the value scale (left edge 0, right edge the maximum).
 */
import type { ChannelLanesSnapshot, LaneSnapshot, TrackerLanesSnapshot } from './worker-types';

/** A lane of the song lane column that is not the chosen one: this much of its bar strength. */
export const LANE_OTHER_ALPHA = 0.35;
/** Note text of a channel whose lane is being edited. */
export const LANE_EDIT_TEXT_ALPHA = 0.35;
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
  cellW = 0,
): number => (lanes?.stripes && stripedChannel(channel) ? lanes.stripes.length * LANE_STRIPE_W : 0) + knobBarsExtra(lanes, channel, cellW);

/**
 * The knob column as bar columns (Amiga Hybrid, bar view): each knob of the track gets a column one
 * effect cell (`cellW`) wide. This is how much wider than its one text cell the knob column then is.
 * The channel reserves it like the stripes, and everything right of the knob column is drawn this far right.
 */
export const knobBarsExtra = (
  lanes: ChannelLanesSnapshot | null | undefined, channel: { collapsed?: boolean; rowTops?: number[]; textLanes?: number } | undefined, cellW: number,
): number => (lanes?.knobBars && stripedChannel(channel) ? Math.max(0, lanes.knobBars.length - 1) * cellW : 0);

/** Space between two bar columns of the knob column. */
export const KNOB_BAR_GAP = 4;

/**
 * The bars of `row` in the knob column that starts at x. Returns whether a bar holds a command on
 * the row: a row without one keeps its text, so a code no bar column shows is never hidden.
 */
export function knobBarRects(
  lanes: ChannelLanesSnapshot, row: number, x: number, y: number, cellW: number, h: number, alpha: number, sink: LaneRectSink,
): boolean {
  let command = false;
  lanes.knobBars?.forEach((l, i) => {
    if (!l?.bars || !l.kinds || row < 0 || row >= l.bars.length) return;
    const b = laneBarRect(l.bars[row], l.kinds[row], cellW - KNOB_BAR_GAP, h);
    if (l.kinds[row] !== BAR_HELD) command = true;
    sink(x + i * cellW + b.x, y + b.y, b.w, b.h, l, (l.parameter === lanes.strong ? 1 : b.alpha) * alpha);
  });
  return command;
}

/** A caret or field offset in a channel whose knob column is `extra` wider: what lies right of the knob column moves with it. */
export const pastKnobBars = (offX: number, knobColumnEnd: number, extra: number): number => (offX >= knobColumnEnd ? offX + extra : offX);

/** A channel that can hold stripes. shortcut: none in a collapsed channel or one with rows of unequal height or several text columns. */
export const stripedChannel = (channel: { collapsed?: boolean; rowTops?: number[]; textLanes?: number } | undefined): boolean =>
  !channel?.collapsed && !channel?.rowTops && (channel?.textLanes ?? 1) <= 1;

export type LaneRectSink = (x: number, y: number, w: number, h: number, lane: LaneSnapshot, alpha: number) => void;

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
 * cell's own strength (ghost rows, muted channel). One rectangle per lane.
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
  // The song lane: bars over its whole column. Only the edited lane shows while one is edited.
  const bar = (l: LaneSnapshot, strength: number): void => {
    if (!l.bars || !l.kinds || row < 0 || row >= l.bars.length) return;
    const b = laneBarRect(l.bars[row], l.kinds[row], w, h);
    sink(x + b.x, y + b.y, b.w, b.h, l, (l.parameter === lanes.strong ? 1 : b.alpha * strength) * alpha);
  };
  if (!lanes.dimText) for (const l of lanes.others) bar(l, LANE_OTHER_ALPHA);
  if (lanes.chosen) bar(lanes.chosen, 1);
}
