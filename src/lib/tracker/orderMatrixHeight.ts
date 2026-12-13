/**
 * Height of the order / position matrix that sits above the pattern editor in every format view.
 * One persisted value (useUIStore.orderMatrixHeight), dragged from the matrix's bottom edge.
 */

export const ORDER_MATRIX_DEFAULT_HEIGHT = 200;
/** A few rows of the matrix stay visible however far it is dragged up. */
export const ORDER_MATRIX_MIN_HEIGHT = 60;
/** Room the pattern editor (and the toolbars sharing its column) always keeps when the matrix is dragged down. */
export const PATTERN_EDITOR_MIN_HEIGHT = 160;
/** Ceiling when the editor column height is unknown (persisted value read at startup). */
const ORDER_MATRIX_MAX_HEIGHT = 1200;

/**
 * Clamp a matrix height. `columnHeight` is the editor column the matrix and the pattern editor share;
 * given, the editor keeps PATTERN_EDITOR_MIN_HEIGHT of it. A non-finite value returns the default.
 */
export function clampOrderMatrixHeight(height: unknown, columnHeight?: number): number {
  if (typeof height !== 'number' || !Number.isFinite(height)) return ORDER_MATRIX_DEFAULT_HEIGHT;
  const max = columnHeight !== undefined && columnHeight > 0
    ? Math.min(ORDER_MATRIX_MAX_HEIGHT, columnHeight - PATTERN_EDITOR_MIN_HEIGHT)
    : ORDER_MATRIX_MAX_HEIGHT;
  return Math.round(Math.max(ORDER_MATRIX_MIN_HEIGHT, Math.min(height, max)));
}
