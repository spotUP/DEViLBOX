/**
 * Height of the order / position matrix that sits above the pattern editor in every format view.
 * One persisted value (useUIStore.orderMatrixHeight), dragged from the matrix's bottom edge.
 */

export const ORDER_MATRIX_DEFAULT_HEIGHT = 200;
/** A few rows of the matrix stay visible however far it is dragged up. */
export const ORDER_MATRIX_MIN_HEIGHT = 60;
/** Room the pattern editor (and the toolbars sharing its column) always keeps when the matrix is dragged down. */
export const PATTERN_EDITOR_MIN_HEIGHT = 160;
/** Ceiling when the column height is unknown (persisted value read at startup). */
const ORDER_MATRIX_MAX_HEIGHT = 1200;

/**
 * Clamp a matrix height. `columnHeight` is the editor column the matrix and the pattern editor share;
 * given, the editor keeps PATTERN_EDITOR_MIN_HEIGHT of it. A non-finite value returns the default.
 */
export function clampOrderMatrixHeight(height: unknown, columnHeight?: number): number {
  return clampPanelHeight(height, ORDER_MATRIX_DEFAULT_HEIGHT, ORDER_MATRIX_MIN_HEIGHT, columnHeight);
}

/** GoatTracker Ultra DAW bottom panel (Mixer / Steps / Presets / Scope), dragged from its top edge. */
export const DAW_BOTTOM_PANEL_DEFAULT_HEIGHT = 220;
/** The tab row and a strip of content stay visible. */
export const DAW_BOTTOM_PANEL_MIN_HEIGHT = 80;

/**
 * Clamp the DAW bottom panel height. `columnHeight` is the room the bottom panel and the piano roll share
 * (view height less toolbar, the arrangement minimum and the handles); the piano roll keeps PATTERN_EDITOR_MIN_HEIGHT.
 */
export function clampDawBottomPanelHeight(height: unknown, columnHeight?: number): number {
  return clampPanelHeight(height, DAW_BOTTOM_PANEL_DEFAULT_HEIGHT, DAW_BOTTOM_PANEL_MIN_HEIGHT, columnHeight);
}

function clampPanelHeight(height: unknown, def: number, min: number, columnHeight?: number): number {
  if (typeof height !== 'number' || !Number.isFinite(height)) return def;
  const max = columnHeight !== undefined && columnHeight > 0
    ? Math.min(ORDER_MATRIX_MAX_HEIGHT, columnHeight - PATTERN_EDITOR_MIN_HEIGHT)
    : ORDER_MATRIX_MAX_HEIGHT;
  return Math.round(Math.max(min, Math.min(height, max)));
}

/**
 * Height a drag or arrow-key step starts from: the panel's rendered height, which a short column may hold
 * below the stored one; the stored height only when the panel is not measurable (0 / not laid out).
 */
export function resizeStartHeight(storedHeight: number, renderedHeight: number | undefined): number {
  return renderedHeight !== undefined && renderedHeight > 0 ? renderedHeight : storedHeight;
}
