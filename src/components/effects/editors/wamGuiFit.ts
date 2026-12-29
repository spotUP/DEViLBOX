/**
 * Sizing rules for a WAM plugin's native GUI inside its editor container.
 *
 * The editor sets the container height from the GUI, and a ResizeObserver on
 * that same container re-runs the fit. A GUI that fills its container (TS9,
 * height 100%) then measures the height the fit just wrote, and each pass grew
 * the container by the padding: it crept downwards forever. The fit therefore
 * reacts to width changes only.
 */
export interface WamGuiFitState {
  lastWidth: number;
}

export function createWamGuiFitState(): WamGuiFitState {
  return { lastWidth: -1 };
}

/** True when the container width changed since the last fit; height changes are the fit's own writes. */
export function wamFitNeeded(state: WamGuiFitState, containerWidth: number): boolean {
  if (containerWidth === state.lastWidth) return false;
  state.lastWidth = containerWidth;
  return true;
}
