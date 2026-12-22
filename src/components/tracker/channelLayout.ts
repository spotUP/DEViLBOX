/**
 * Shared channel layout data between PatternEditorCanvas and TrackScopesStrip.
 * PatternEditorCanvas writes layout on every frame; TrackScopesStrip reads it.
 * Using a plain mutable object (not a store) to avoid re-render overhead.
 */
export interface ChannelLayout {
  offsets: number[];
  widths: number[];
  scrollLeft: number;
  numChannels: number;
}

export const channelLayout: ChannelLayout = {
  offsets: [] as number[],
  widths: [] as number[],
  scrollLeft: 0,
  numChannels: 0,
};

const layoutListeners = new Set<() => void>();

/** Writers call this after changing channelLayout, so a sleeping reader redraws. */
export function notifyChannelLayout(): void {
  for (const fn of layoutListeners) fn();
}

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Write a computed layout into `out` and wake the readers, only when the
 * values changed. Every pattern/order message from an engine (GoatTracker
 * Ultra sends one per pattern on load) gives the editor new arrays with the
 * same numbers; a notify for each made the aligned order matrix set state per
 * message, and React threw "Maximum update depth exceeded". Returns whether
 * anything was published.
 */
export function publishChannelLayout(
  out: ChannelLayout,
  offsets: number[],
  widths: number[],
  numChannels: number,
): boolean {
  if (out.numChannels === numChannels && sameNumbers(out.offsets, offsets) && sameNumbers(out.widths, widths)) {
    return false;
  }
  out.offsets = offsets;
  out.widths = widths;
  out.numChannels = numChannels;
  notifyChannelLayout();
  return true;
}

/** An aligned sub-editor (order matrix) scrolled sideways: the main editor adopts this position. */
export function publishSharedScrollLeft(left: number): void {
  channelLayout.scrollLeft = left;
  notifyChannelLayout();
}

export function subscribeChannelLayout(fn: () => void): () => void {
  layoutListeners.add(fn);
  return () => { layoutListeners.delete(fn); };
}

export interface ScopeCell { x: number; w: number }

/**
 * Where each channel's scope sits in the strip above the pattern editor. The
 * scopes span the strip edge to edge, each with its pattern column's share of
 * the width, and stay put while the editor scrolls sideways (owner,
 * 2026-10-20: "the scopes move when I scroll the channels"). Equal cells
 * across the width only while the editor has published no layout for these
 * channels.
 */
export function scopeCells(
  numChannels: number,
  stripWidth: number,
  layout: { offsets: readonly number[]; widths: readonly number[]; numChannels: number },
): ScopeCell[] {
  const aligned = layout.numChannels === numChannels
    && layout.offsets.length >= numChannels && layout.widths.length >= numChannels;
  const cells: ScopeCell[] = [];
  const gap = 1;
  if (aligned && numChannels > 0) {
    const first = layout.offsets[0];
    const last = layout.offsets[numChannels - 1] + layout.widths[numChannels - 1];
    if (last > first) {
      const scale = stripWidth / (last - first);
      for (let i = 0; i < numChannels; i++) {
        const x = Math.round((layout.offsets[i] - first) * scale);
        const end = i === numChannels - 1 ? stripWidth : Math.round((layout.offsets[i + 1] - first) * scale);
        cells.push({ x, w: Math.max(0, end - x - (i === numChannels - 1 ? 0 : gap)) });
      }
      return cells;
    }
  }
  const w = (stripWidth - (numChannels - 1) * gap) / numChannels;
  for (let i = 0; i < numChannels; i++) cells.push({ x: i * (w + gap), w });
  return cells;
}

/**
 * Share spare canvas width out across the channels so a few channels fill the
 * canvas. `widths` are the minimum widths (0 = a hidden channel, kept 0) and are never shrunk: with no spare
 * width (many channels, a narrow canvas) they come back unchanged and the
 * canvas scrolls. Each channel grows in proportion to its own minimum width;
 * the pattern renderer and hit-testing centre the cell text inside the wider
 * column, so the extra width becomes even padding either side of the notes.
 * Integer widths, the rounding remainder goes to the last channel so the
 * channels end exactly at the canvas edge. availableWidth <= 0 disables it.
 */
export function stretchChannelWidths(
  widths: readonly number[],
  leftEdge: number,
  availableWidth: number,
): number[] {
  const content = widths.reduce((a, b) => a + b, 0);
  const spare = availableWidth - leftEdge - content;
  if (availableWidth <= 0 || spare <= 0 || widths.length === 0 || content <= 0) return [...widths];
  const out = widths.map(w => w + Math.floor((spare * w) / content));
  const given = out.reduce((a, b) => a + b, 0) - content;
  // The remainder goes to the last SHOWN channel: a hidden channel is width 0 and stays 0.
  let last = out.length - 1;
  while (last > 0 && out[last] === 0) last--;
  out[last] += spare - given;
  return out;
}

/** Width of the "+" (Add Channel) column at the right end of the channel header, DOM px. */
export const ADD_CHANNEL_BUTTON_PX = 48;

/**
 * Canvas width the channels may fill. When the Add Channel button is shown it
 * keeps its own column at the right: channels stretched to the full canvas
 * width pushed it past the clipped header edge, so there was no way to add a
 * channel (owner 2026-10-20).
 */
export function channelAreaWidth(canvasWidth: number, showAddChannel: boolean): number {
  return showAddChannel ? Math.max(0, canvasWidth - ADD_CHANNEL_BUTTON_PX) : canvasWidth;
}

/** Pattern font size at scale 1 (px); the renderers draw at this size. */
export const PATTERN_FONT_PX = 14;

/**
 * Smallest pattern font fit may shrink to (px): owner 2026-12-21 "the fit mode
 * needs to stay within readable text size". Past it the channels stop
 * shrinking and the pattern scrolls horizontally.
 */
export const MIN_FIT_FONT_PX = 12;
/** MIN_FIT_FONT_PX as a scale of PATTERN_FONT_PX. */
export const MIN_FIT_SCALE = MIN_FIT_FONT_PX / PATTERN_FONT_PX;

/** Padding inside an open channel's minimum width (desktop main grid). */
export const CHANNEL_PAD = 60;
/** What fit may take that padding down to once the text is at its smallest. */
export const MIN_FIT_CHANNEL_PAD = 16;
/**
 * The scale at which the channels fill the canvas width. `widths` are
 * the channels' minimum widths and `leftEdge` the gutter before channel 0, both
 * at scale 1. Channels too wide shrink. Channels that fit grow up to `maxScale`
 * (default 1: never enlarge); the tracker passes the zoom maximum so a few
 * channels fill the width with readable text instead of empty side padding
 * (owner 2026-12-10: Dave Lowe text tiny, about 160% looked right).
 * No lower limit here; fitAndStretchChannelWidths holds fit at MIN_FIT_SCALE
 * and lets the pattern scroll past it (owner 2026-12-21, replacing the
 * 2026-10-20 "every channel on screen however small" rule). Unknown width
 * (<= 0) returns 1.
 */
export function fitChannelScale(
  widths: readonly number[],
  leftEdge: number,
  availableWidth: number,
  maxScale: number = 1,
): number {
  const content = leftEdge + widths.reduce((a, b) => a + b, 0);
  if (availableWidth <= 0 || widths.length === 0 || content <= 0) return 1;
  return Math.min(Math.max(maxScale, 1), availableWidth / content);
}

export interface FittedChannelWidths {
  /** Scale the pattern is drawn at; 1 when nothing was shrunk. */
  scale: number;
  /** `leftEdge` at the chosen scale, whole canvas px. */
  leftEdge: number;
  /** Channel widths in canvas px: shrunk to fit, then spare width stretched. */
  widths: number[];
}

/**
 * Fit first, then stretch: shrink the channels (when `fit` is on) so all of
 * them fit the canvas, then share any spare width out with stretchChannelWidths.
 * With fit off the pattern is drawn at `manualScale` (the zoom slider) instead.
 * Shrunk widths are floored so their sum never passes the canvas width.
 * Bitmap-font looks scale freely too: fit and zoom are never snapped to whole
 * glyph steps (that snap broke fit and the zoom slider, owner 2026-12-08).
 * `headerMinPx[i]` is the narrowest channel i's DOM header can be (0 or left
 * out: none). Fit stops shrinking once a channel would go below it (scale
 * floor, at most 1) and every width is held at it, so with many channels the
 * pattern scrolls instead of the headers overflowing (owner 2026-12-21).
 * `minFitScale` is the readable-text floor of a view that can scroll sideways;
 * a view that cannot (the DJ deck) passes 0, or its last channels are cut off.
 * `padSlack` is the empty side padding (px at scale 1) each channel may give up
 * when it is still too wide at that floor: the padding goes before a channel is
 * pushed off screen (owner 2026-12-22: TFMX channel 4 sat behind the pattern pool).
 * `scaleWidths` are the widths the scale is fitted to when the drawn ones change with the cursor
 * (shownEffectColumns.ts), so the text keeps one size.
 */
export function fitAndStretchChannelWidths(
  minWidths: readonly number[],
  leftEdge: number,
  availableWidth: number,
  fit: boolean,
  manualScale: number = 1,
  maxFitScale: number = 1,
  headerMinPx: readonly number[] = [],
  minFitScale: number = MIN_FIT_SCALE,
  padSlack: number = 0,
  scaleWidths: readonly number[] = minWidths,
): FittedChannelWidths {
  // Fit on: the scale that fills the width. Fit off: the hand-set zoom (1 = the base font).
  let scaleFloor = 0;
  scaleWidths.forEach((w, i) => { if (w > 0 && (headerMinPx[i] ?? 0) > 0) scaleFloor = Math.max(scaleFloor, Math.min(1, headerMinPx[i] / w)); });
  const scale = fit ? Math.max(minFitScale, scaleFloor, fitChannelScale(scaleWidths, leftEdge, availableWidth, maxFitScale)) : manualScale;
  const scaled = minWidths.map((w, i) => (w <= 0 ? w : Math.max(scale === 1 ? w : Math.floor(w * scale), headerMinPx[i] ?? 0)));
  const edge = Math.floor(leftEdge * scale);
  const over = edge + scaled.reduce((a, b) => a + b, 0) - availableWidth;
  if (fit && availableWidth > 0 && over > 0 && padSlack > 0) {
    const give = scaled.map((w, i) => (w <= 0 ? 0 : Math.max(0, Math.min(Math.floor(padSlack * scale), w - (headerMinPx[i] ?? 0)))));
    const share = Math.min(1, over / Math.max(1, give.reduce((a, b) => a + b, 0)));
    give.forEach((g, i) => { scaled[i] -= Math.ceil(g * share); });
  }
  return { scale, leftEdge: edge, widths: stretchChannelWidths(scaled, edge, availableWidth) };
}
