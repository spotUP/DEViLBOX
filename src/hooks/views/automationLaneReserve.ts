/**
 * Width every channel reserves at its right edge while automation lanes are
 * shown. Fixed, whatever the channel's lane count: lanes subdivide this slot,
 * so a lane that appears mid-recording (Auto Dub) never shifts channel widths.
 * Single source for usePatternEditor, PatternEditorCanvas (layout, headers,
 * meters, worker renderer, hit-testing) and AutomationLanes (curve placement).
 */
export const AUTOMATION_LANE_WIDTH = 56;

/** Lane width a channel reserves: none when lanes are off or the channel is collapsed. */
export function laneReserveWidth(showLanes: boolean, collapsed: boolean | undefined): number {
  return showLanes && !collapsed ? AUTOMATION_LANE_WIDTH : 0;
}

/** Space a collapsed channel adds to its note column so the header still fits
 *  the channel number plus mute, solo and expand buttons (desktop canvas). */
export const COLLAPSED_CHANNEL_PAD = 56;
