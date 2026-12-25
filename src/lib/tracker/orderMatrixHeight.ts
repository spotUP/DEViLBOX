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

/** GoatTracker Ultra Studio table editor below the sound designer, dragged from its top edge. */
export const GT_STUDIO_TABLE_MIN_HEIGHT = 80;
/** Until dragged (stored null), the table editor takes this share of the column under the toolbar. */
export const GT_STUDIO_TABLE_DEFAULT_SHARE = 0.4;

/** Clamp a stored Studio table height; null (never dragged, or reset) stays null. */
export function clampGtStudioTableHeight(height: unknown, columnHeight?: number): number | null {
  return clampOptionalPanelHeight(height, GT_STUDIO_TABLE_MIN_HEIGHT, columnHeight);
}

/** Rendered Studio table height: the dragged one, else the default share; the designer above keeps PATTERN_EDITOR_MIN_HEIGHT. */
export function gtStudioTableRenderHeight(stored: number | null, columnHeight: number): number {
  const wanted = stored ?? Math.floor(columnHeight * GT_STUDIO_TABLE_DEFAULT_SHARE);
  return clampPanelHeight(wanted, GT_STUDIO_TABLE_MIN_HEIGHT, GT_STUDIO_TABLE_MIN_HEIGHT, columnHeight);
}

/** Dub Deck strip below the pattern grid, dragged from its top edge. Its CSS cap (75cqh) still bounds the top. */
export const DUB_DECK_MIN_HEIGHT = 60;

/** Clamp a dragged Dub Deck height; null means the deck follows its content (with its glide). */
export function clampDubDeckUserHeight(height: unknown): number | null {
  return clampOptionalPanelHeight(height, DUB_DECK_MIN_HEIGHT);
}

/** Macro and modulator panel above a synth's controls, dragged from its bottom edge; its CSS cap bounds the top. */
export const MODULATION_PANEL_MIN_HEIGHT = 60;

/** Clamp a dragged modulator panel height; null means the panel follows its content. */
export function clampModulationPanelHeight(height: unknown): number | null {
  return clampOptionalPanelHeight(height, MODULATION_PANEL_MIN_HEIGHT);
}

function clampOptionalPanelHeight(height: unknown, min: number, columnHeight?: number): number | null {
  if (typeof height !== 'number' || !Number.isFinite(height)) return null;
  return clampPanelHeight(height, min, min, columnHeight);
}

function clampPanelHeight(height: unknown, def: number, min: number, columnHeight?: number): number {
  if (typeof height !== 'number' || !Number.isFinite(height)) return def;
  const max = columnHeight !== undefined && columnHeight > 0
    ? Math.min(ORDER_MATRIX_MAX_HEIGHT, columnHeight - PATTERN_EDITOR_MIN_HEIGHT)
    : ORDER_MATRIX_MAX_HEIGHT;
  return Math.round(Math.max(min, Math.min(height, max)));
}

/**
 * Side panels dragged by their inner edge (VerticalResizeHandle axis="x"). Only dragged widths are stored
 * (useUIStore.sidePanelWidths); an absent id means the panel's own default width. Value = minimum width.
 */
export const SIDE_PANEL_MIN_WIDTH = {
  /** Tracker instrument list (right); undragged it follows its content. */
  instrumentList: 160,
  /** SID Factory II order lists beside the pattern grid (left); default 280. */
  sf2OrderMatrix: 120,
  /** MaxTrax controls (right); default 224. */
  maxTraxControls: 160,
  /** SuperCollider editor parameter panel (right); default 208. */
  superColliderParams: 140,
  /** Drum kit editor parameter panel (right); default 320. */
  drumKitParams: 200,
  /** Modular matrix module parameter sidebar (right); default 256. */
  modularMatrixModule: 160,
  /** VJ preset browser category list (left); default 192. */
  vjPresetCategories: 120,
} as const;
export type SidePanelId = keyof typeof SIDE_PANEL_MIN_WIDTH;
export type SidePanelWidths = Partial<Record<SidePanelId, number>>;
/** Width the editor sharing the row with a side panel always keeps. */
export const EDITOR_MIN_WIDTH = 240;
const SIDE_PANEL_MAX_WIDTH = 1600;

/** Clamp a dragged side-panel width; `rowWidth` (the row it shares with the editor) lets the editor keep EDITOR_MIN_WIDTH. */
export function clampSidePanelWidth(id: SidePanelId, width: number, rowWidth?: number): number {
  const max = rowWidth !== undefined && rowWidth > 0 ? Math.min(SIDE_PANEL_MAX_WIDTH, rowWidth - EDITOR_MIN_WIDTH) : SIDE_PANEL_MAX_WIDTH;
  return Math.round(Math.max(SIDE_PANEL_MIN_WIDTH[id], Math.min(width, max)));
}

/** Validate persisted side-panel widths: unknown ids and non-finite values are dropped. */
export function clampSidePanelWidths(widths: unknown): SidePanelWidths {
  const out: SidePanelWidths = {};
  if (typeof widths !== 'object' || widths === null) return out;
  for (const [id, w] of Object.entries(widths)) {
    if (id in SIDE_PANEL_MIN_WIDTH && typeof w === 'number' && Number.isFinite(w)) out[id as SidePanelId] = clampSidePanelWidth(id as SidePanelId, w);
  }
  return out;
}

/**
 * Height a drag or arrow-key step starts from: the panel's rendered height, which a short column may hold
 * below the stored one; the stored height only when the panel is not measurable (0 / not laid out).
 */
export function resizeStartHeight(storedHeight: number, renderedHeight: number | undefined): number {
  return renderedHeight !== undefined && renderedHeight > 0 ? renderedHeight : storedHeight;
}
