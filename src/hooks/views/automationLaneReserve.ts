import type { AutomationCurve } from '@typedefs/automation';

/**
 * Width a channel with automation lanes reserves at its right edge while lanes
 * are shown. Fixed, whatever the lane count: lanes subdivide this slot. A
 * channel with no lane in use reserves nothing, so unused lanes leave no gap.
 * Single source for usePatternEditor, PatternEditorCanvas (layout, headers,
 * meters, worker renderer, hit-testing) and AutomationLanes (curve placement).
 */
export const AUTOMATION_LANE_WIDTH = 56;

/** Lane width a channel reserves: none when lanes are off, the channel is
 *  collapsed, or the channel has no lane in use. */
export function laneReserveWidth(showLanes: boolean, collapsed: boolean | undefined, hasLanes: boolean): number {
  return showLanes && !collapsed && hasLanes ? AUTOMATION_LANE_WIDTH : 0;
}

interface LaneSelection { activeParameter?: string; activeParameters?: string[] }

/** Per channel, the parameters that own a lane in this pattern: the
 *  explicitly active ones first, then any with curve points. Empty = no lane.
 *  The one lane list layout (hasLanes) and AutomationLanes (slots) read. */
export function channelLaneParamLists(
  channelLanes: ReadonlyMap<number, LaneSelection>,
  curves: readonly AutomationCurve[],
  patternId: string | undefined,
  channelCount: number,
  channelIndexOffset = 0,
): string[][] {
  const lists: string[][] = [];
  for (let i = 0; i < channelCount; i++) {
    const lane = channelLanes.get(i);
    const merged = lane?.activeParameters?.length
      ? [...lane.activeParameters]
      : lane?.activeParameter ? [lane.activeParameter] : [];
    for (const c of curves) {
      if (c.patternId === patternId && c.channelIndex === i + channelIndexOffset
        && c.points.length > 0 && !merged.includes(c.parameter)) merged.push(c.parameter);
    }
    lists.push(merged);
  }
  return lists;
}

/** Store selector form: '1' per channel with a lane in use, else '0'. A string
 *  so layout memos only re-run when a channel gains or loses its lanes,
 *  not on every curve edit. */
export function laneChannelMask(
  state: { channelLanes: ReadonlyMap<number, LaneSelection>; curves: readonly AutomationCurve[] },
  patternId: string | undefined,
  channelCount: number,
): string {
  return channelLaneParamLists(state.channelLanes, state.curves, patternId, channelCount)
    .map(l => (l.length > 0 ? '1' : '0')).join('');
}

/** Space a collapsed channel adds to its note column so the header still fits
 *  the channel number plus mute, solo and expand buttons (desktop canvas). */
export const COLLAPSED_CHANNEL_PAD = 56;
