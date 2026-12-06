/**
 * Width every channel reserves at its right edge while automation lanes are
 * shown. Fixed, whatever the channel's lane count: lanes subdivide this slot,
 * so a lane that appears mid-recording (Auto Dub) never shifts channel widths.
 * Single source for usePatternEditor, PatternEditorCanvas (layout, headers,
 * meters, worker renderer, hit-testing) and AutomationLanes (curve placement).
 */
export const AUTOMATION_LANE_WIDTH = 56;
