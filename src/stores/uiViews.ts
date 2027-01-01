/**
 * The app's view registry: every main view, and every tracker sub-view.
 *
 * `activeView` holds one of MAIN_VIEWS; the tracker view shows one of
 * TRACKER_SUB_VIEWS. Anything that switches views by name - the MCP
 * set_active_view tool, the soak driver - resolves the name here, so a name
 * that is not a view is refused instead of being written into the store.
 * The MCP tool once offered 'mixer', 'studio', 'arrangement', 'split' and
 * 'pianoroll' and wrote them straight into activeView, which leaves the page
 * with no view mounted (2026-10-12).
 *
 * A sub-view is listed here only while TrackerView draws it: the 'sunvox' name outlived its Pixi view and
 * left every SunVox song on an empty editor (2026-12-19).
 */

export const MAIN_VIEWS = ['tracker', 'dj', 'launcher', 'drumpad', 'vj'] as const;
export type MainView = typeof MAIN_VIEWS[number];

export const TRACKER_SUB_VIEWS = ['tracker', 'grid', 'pianoroll', 'matrix'] as const;
export type TrackerSubView = typeof TRACKER_SUB_VIEWS[number];

/** Every name a view switch accepts: the main views plus the tracker sub-views. */
export const VIEW_TARGETS: readonly string[] = [
  ...MAIN_VIEWS,
  ...TRACKER_SUB_VIEWS.filter((v) => !(MAIN_VIEWS as readonly string[]).includes(v)),
];

export interface ResolvedView {
  activeView: MainView;
  /** Set only when the target names a tracker sub-view. */
  trackerViewMode?: TrackerSubView;
}

/** The main view (and tracker sub-view) a name selects, or null when it names no view. */
export function resolveViewTarget(name: unknown): ResolvedView | null {
  if (typeof name !== 'string') return null;
  if (name === 'tracker') return { activeView: 'tracker', trackerViewMode: 'tracker' };
  if ((MAIN_VIEWS as readonly string[]).includes(name)) return { activeView: name as MainView };
  if ((TRACKER_SUB_VIEWS as readonly string[]).includes(name)) {
    return { activeView: 'tracker', trackerViewMode: name as TrackerSubView };
  }
  return null;
}

/**
 * A phone has one view more than MAIN_VIEWS: Instruments (owner 2027-01-01: "The instrument dialog needs to be it's
 * own page on mobile"). It is held beside `activeView`, not in it: the desktop and the tablet have no such view, and
 * a name stored there would leave them with nothing mounted. 'sound' is the editor of the current instrument, 'list'
 * the instrument list of the same page.
 */
export type InstrumentsPagePart = 'sound' | 'list';

/** Set on <html> while the phone layout is on screen (AppLayout, useBottomBarFlag). */
export const PHONE_LAYOUT_ATTRIBUTE = 'data-phone';

/** True while the phone layout is on screen: there the instrument editor is a page, not a dialog. */
export function phoneLayoutShown(): boolean {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute(PHONE_LAYOUT_ATTRIBUTE);
}
