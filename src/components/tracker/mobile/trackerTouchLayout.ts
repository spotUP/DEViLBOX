/**
 * Which touch layout the tracker takes (owner decisions 2026-12-20 and 2026-12-25, mockup
 * `?mobile-mock` tracker-a): a phone has the input dock under the grid, and held
 * sideways one row of tools above it and two octaves of keys under it (owner 2026-12-29); a tablet has the dock under the grid and Order list and Instruments as a side
 * column, 240 px upright and 320 px sideways. A desktop has none of it.
 */
import { isTouchTablet, type BreakpointState } from '@hooks/useBreakpoint';

export interface TrackerTouchLayout {
  /** Touch bar above the grid, panel sheets and the input dock. */
  touch: boolean;
  /** Where the input dock lies when it is shown. */
  dock: 'none' | 'bottom' | 'keys';
  /** Tablet only: the side column with Order list and Instruments. */
  sidePanels: 'none' | 'narrow' | 'wide';
}

export function trackerTouchLayout(s: Pick<BreakpointState, 'isPhone' | 'isCoarsePointer' | 'width' | 'height'>): TrackerTouchLayout {
  const tablet = isTouchTablet(s);
  const sideways = s.width > s.height;
  if (s.isPhone) return { touch: true, dock: sideways ? 'keys' : 'bottom', sidePanels: 'none' };
  if (tablet) return { touch: true, dock: 'bottom', sidePanels: sideways ? 'wide' : 'narrow' };
  return { touch: false, dock: 'none', sidePanels: 'none' };
}
