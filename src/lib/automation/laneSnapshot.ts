/**
 * The automation lanes of a song as data: what the channel header reads (name, held value, chosen
 * lane) and what the pattern grid renderers draw behind the notes (the `lanes` worker message).
 * Plan: thoughts/shared/plans/2026-12-22-automation-lanes-look.md.
 */
import type { AutomationCurve } from '@typedefs/automation';
import { songLaneKey, type ChannelLanesSnapshot, type LaneSnapshot, type TrackerLanesSnapshot } from '@engine/renderer/worker-types';
import { parseColor } from '@engine/renderer/glyph-atlas';
import { sampleLane, type LaneSamples } from './lanePath';
import { laneColor } from './laneColors';
import { isAtRest } from './laneRest';
import { laneBarData, stripeParameters } from './laneBars';

export interface LaneInfo extends LaneSamples {
  parameter: string;
  color: string;
  /** Drawn behind the notes: it moves, or it is held away from its resting value (laneRest.ts). */
  drawn: boolean;
  /** One value and one kind per row: the stripe of bars (laneBars.ts laneBarData). */
  bars: Float32Array;
  kinds: Uint8Array;
}

export interface ChannelLaneInfo {
  /** Every lane with points, in curve order: moving and held. */
  lanes: LaneInfo[];
  /** Parameter of the chosen lane (see chosenLane); null when no lane moves. */
  chosen: string | null;
}

interface LaneSelection { activeParameter?: string }
interface PatternShape { id: string; length: number }

// Store curves are immutable (immer): an unchanged curve keeps its bars across rebuilds.
const sampled = new WeakMap<AutomationCurve, { length: number; info: LaneInfo | null }>();

function laneInfo(curve: AutomationCurve, patternLength: number): LaneInfo | null {
  const hit = sampled.get(curve);
  if (hit && hit.length === patternLength) return hit.info;
  const s = sampleLane(curve.points, curve.mode);
  const info = s ? {
    ...s,
    parameter: curve.parameter,
    color: laneColor(curve.parameter),
    drawn: !s.held || !isAtRest(curve, s.value),
    ...laneBarData(curve.points, curve.mode, patternLength),
  } : null;
  sampled.set(curve, { length: patternLength, info });
  return info;
}

/**
 * The chosen lane of a channel: the one drawn as a fill, named in the header. It is the channel's
 * active parameter (useAutomationStore channelLanes) when that lane moves in this pattern; else
 * the moving lane with the widest value range, the first of them on a tie. Derived, never stored.
 */
export function chosenLane(activeParameter: string | undefined, lanes: readonly LaneInfo[]): string | null {
  let best: LaneInfo | null = null;
  for (const l of lanes) {
    if (l.held) continue;
    if (l.parameter === activeParameter) return l.parameter;
    if (!best || l.range > best.range) best = l;
  }
  return best?.parameter ?? null;
}

/** Value (0..1) of a lane at the middle of `row`; the held value for a held lane. */
export function laneValueAtRow(lane: LaneInfo, row: number): number {
  // The bar of the row (laneBarData): the value the lane has on it.
  return lane.held ? lane.value : lane.bars[Math.floor(row)] ?? lane.value;
}

/** Lanes of one channel of one pattern (channel -1 = the song lane). */
export function channelLaneInfo(
  curves: readonly AutomationCurve[],
  channelLanes: ReadonlyMap<number, LaneSelection>,
  patternId: string,
  channelIndex: number,
  patternLength: number,
): ChannelLaneInfo {
  const lanes: LaneInfo[] = [];
  for (const c of curves) {
    if (c.patternId !== patternId || c.channelIndex !== channelIndex) continue;
    if (lanes.some((l) => l.parameter === c.parameter)) continue;
    const info = laneInfo(c, patternLength);
    if (info) lanes.push(info);
  }
  return { lanes, chosen: chosenLane(channelLanes.get(channelIndex)?.activeParameter, lanes) };
}

const toSnapshot = (l: LaneInfo): LaneSnapshot => {
  const [r, g, b] = parseColor(l.color);
  return { parameter: l.parameter, color: l.color, rgb: [r, g, b], bars: l.bars, kinds: l.kinds };
};

export interface LanesSnapshotOptions {
  /** Lane under the pointer: drawn at full strength. */
  hover?: { channelIndex: number; parameter: string } | null;
  /** Width of the song lane's column in canvas pixels; 0 = the song lane is not drawn. */
  songLaneWidth?: number;
  /** Amiga Hybrid, bar view: the lanes that are a view of cells (`fromCells`) are bar columns of the knob column, not stripes. */
  knobBars?: boolean;
  /** Only the knob bars: the lanes are switched off, so no stripes and no song lane. */
  knobBarsOnly?: boolean;
}

/**
 * The `lanes` worker message: per pattern id, per channel, the drawn lanes; the song lane
 * (channel -1) under songLaneKey. A held lane away from its resting value is one of the thin lines,
 * never chosen by itself; a held lane at rest is left out. Null when no lane in the song is drawn,
 * so the renderers do nothing. `editing` names the lane being edited: it becomes its channel's
 * chosen lane, held or not, and the channel's note text dims.
 */
export function buildLanesSnapshot(
  patterns: readonly PatternShape[],
  curves: readonly AutomationCurve[],
  channelLanes: ReadonlyMap<number, LaneSelection>,
  editing: { channelIndex: number; parameter: string } | null = null,
  { hover = null, songLaneWidth = 0, knobBars = false, knobBarsOnly = false }: LanesSnapshotOptions = {},
): TrackerLanesSnapshot | null {
  if (knobBarsOnly) { curves = curves.filter((c) => c.fromCells); songLaneWidth = 0; }
  if (curves.length === 0) return null;
  const lengths = new Map<string, number>();
  for (const p of patterns) lengths.set(p.id, p.length);
  const byChannel = new Map<string, Map<number, LaneInfo[]>>();
  for (const c of curves) {
    const length = lengths.get(c.patternId);
    if (length === undefined || c.channelIndex < -1 || (c.channelIndex === -1 && songLaneWidth <= 0)) continue;
    const info = laneInfo(c, length);
    if (!info) continue;
    let channels = byChannel.get(c.patternId);
    if (!channels) byChannel.set(c.patternId, channels = new Map());
    const list = channels.get(c.channelIndex);
    if (!list) channels.set(c.channelIndex, [info]);
    else if (!list.some((l) => l.parameter === info.parameter)) list.push(info);
  }
  let out: TrackerLanesSnapshot | null = null;
  // The song lane (channel -1): behind its own column, as before.
  for (const [patternId, channels] of byChannel) {
    const lanes = channels.get(-1);
    if (!lanes) continue;
    const edited = editing?.channelIndex === -1 ? lanes.find((l) => l.parameter === editing.parameter) : undefined;
    const drawn = lanes.filter((l) => l.drawn);
    if (drawn.length === 0 && !edited) continue;
    const chosen = chosenLane(channelLanes.get(-1)?.activeParameter, lanes);
    const front = edited ?? drawn.find((l) => l.parameter === chosen);
    const entry: ChannelLanesSnapshot = { chosen: front ? toSnapshot(front) : null, others: drawn.filter((l) => l !== front).map(toSnapshot), width: songLaneWidth };
    if (edited) entry.dimText = true;
    if (hover?.channelIndex === -1) entry.strong = hover.parameter;
    (out ??= {})[songLaneKey(patternId)] = [entry];
  }
  // Channels: every lane is a stripe of bars, held lanes too, in the same place in every pattern
  // of the song, so a channel keeps its width from pattern to pattern.
  const striped = new Map<number, string[]>();
  for (const c of curves) if (c.channelIndex >= 0 && !striped.has(c.channelIndex)) striped.set(c.channelIndex, stripeParameters(curves, c.channelIndex, knobBars ? false : undefined));
  const laneOf = (lanes: LaneInfo[] | undefined, parameter: string) => { const l = lanes?.find((x) => x.parameter === parameter); return l ? toSnapshot(l) : null; };
  if (striped.size > 0) {
    for (const p of patterns) {
      const row = ((out ??= {})[p.id] ??= []);
      for (const [ch, parameters] of striped) {
        const lanes = byChannel.get(p.id)?.get(ch);
        const entry: ChannelLanesSnapshot = {
          chosen: null, others: [],
          stripes: parameters.map((parameter) => laneOf(lanes, parameter)),
        };
        const knobs = knobBars ? stripeParameters(curves, ch, true) : [];
        if (knobs.length > 0) entry.knobBars = knobs.map((parameter) => laneOf(lanes, parameter));
        if (hover?.channelIndex === ch) entry.strong = hover.parameter;
        while (row.length < ch) row.push(null);
        row[ch] = entry;
      }
    }
  }
  return out;
}
