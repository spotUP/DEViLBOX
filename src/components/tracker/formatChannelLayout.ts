/**
 * Channel widths and offsets for the format-mode pattern canvas.
 *
 * Each channel is as wide as its columns plus padding. When the channels
 * together are narrower than the canvas, the spare width is shared out so the
 * headers and columns fill the canvas; the per-channel views (MusicLine,
 * Hippel, Sonix, SunTronic) put one channel in each canvas, and a header
 * that stops two thirds across its column was the owner's F36 (2026-10-04).
 * With `fit` on, the whole pattern is first shrunk (fitScale, no lower limit)
 * so every channel is on screen.
 */
import { fitAndStretchChannelWidths } from './channelLayout';
import { columnChars } from '@/lib/tracker/caretGeometry';
import type { ColumnDef, FormatChannel } from '@/components/shared/format-editor-types';
import type { FormatThemeLayers } from '@/stores/formatTheme';

/** Desktop canvas metrics: character cell, row-number gutter, gap between columns, padding per channel. */
export const FORMAT_CHAR_WIDTH = 10;
export const FORMAT_GUTTER_WIDTH = 40;
export const FORMAT_COLUMN_GAP = 4;
export const FORMAT_CHANNEL_PAD = 40;

/**
 * Row-number gutter for a row number format (design card `grid`, else the user's 2-digit hex/decimal): the default
 * gutter holds 3 glyphs, each further digit widens it by one character cell.
 */
export function formatGutterWidth(rowNumber?: FormatThemeLayers['rowNumber']): number {
  const digits = rowNumber ? Number(rowNumber.slice(-1)) : 2;
  return FORMAT_GUTTER_WIDTH + Math.max(0, digits - 3) * FORMAT_CHAR_WIDTH;
}

/**
 * Width a one-channel format grid needs (row-number gutter plus the channel), so a step table can size its canvas to
 * its columns instead of a parent's full width, where the stretch would spread the columns across it.
 */
export function formatGridWidth(columns: readonly ColumnDef[]): number {
  const content = columns.reduce((sum, col) => sum + columnChars(col) * FORMAT_CHAR_WIDTH + FORMAT_COLUMN_GAP, 0) - FORMAT_COLUMN_GAP;
  return FORMAT_GUTTER_WIDTH + content + FORMAT_CHANNEL_PAD;
}

/**
 * Left edge of each column's glyphs inside a channel, in scale-1 px, as the renderer draws them: the content is
 * centred in the channel (TrackerGLRenderer / TrackerCanvas2DRenderer data-driven path). Header labels and hit-tests
 * read this so they line up with the drawn columns.
 */
export function formatColumnLefts(columns: readonly ColumnDef[], channelWidth: number, charWidth = FORMAT_CHAR_WIDTH, columnGap = FORMAT_COLUMN_GAP): number[] {
  const content = columns.reduce((sum, col) => sum + columnChars(col) * charWidth + columnGap, 0) - columnGap;
  let x = Math.floor((channelWidth - content) / 2);
  return columns.map(col => { const left = x; x += columnChars(col) * charWidth + columnGap; return left; });
}

/**
 * Where a channel's VU meter is centred, from the channel's left edge: the middle of the widest span with no glyphs
 * (channel edges, column gaps, and the part of a column slot a long header label widens past its glyphs, which are
 * drawn from the slot's left). Centred on the channel instead, the meter covered the GoatTracker instrument numbers.
 */
export function formatMeterCenter(columns: readonly ColumnDef[], channelWidth: number, charWidth = FORMAT_CHAR_WIDTH, columnGap = FORMAT_COLUMN_GAP): number {
  const lefts = formatColumnLefts(columns, channelWidth, charWidth, columnGap);
  let start = 0;
  let best = { from: 0, to: channelWidth };
  let bestWidth = -1;
  const consider = (from: number, to: number) => { if (to - from > bestWidth) { bestWidth = to - from; best = { from, to }; } };
  columns.forEach((col, i) => {
    consider(start, lefts[i]);
    start = lefts[i] + col.charWidth * charWidth;
  });
  consider(start, channelWidth);
  return (best.from + best.to) / 2;
}

/** The column-label row only repeats the channel header when every channel is one column labelled as the channel (order lists). */
export function formatColumnLabelsRepeatHeader(channels: readonly FormatChannel[], columns: readonly ColumnDef[]): boolean {
  return channels.every(ch => {
    const cols = ch.columns ?? columns;
    return cols.length === 1 && !!ch.label && cols[0].label.toLowerCase() === ch.label.toLowerCase();
  });
}

export interface FormatChannelLayout {
  numChannels: number;
  channelOffsets: number[];
  channelWidths: number[];
  /**
   * Right edge of the last channel, from the canvas's left edge; with `gutter` given, from the end of the row-number
   * gutter instead (the pattern path's definition, which allChannelsFit, the scroll strip and the scroll range add the
   * gutter to).
   */
  totalChannelsWidth: number;
  /** Scale the pattern is drawn at (1 unless fit shrank it). */
  fitScale: number;
}

export interface FormatChannelLayoutInput {
  formatChannels: FormatChannel[];
  formatColumns: ColumnDef[];
  /** Character cell width in pixels. */
  charWidth: number;
  /** Where channel 0 starts: row-number gutter plus the global lane when shown. */
  leftEdge: number;
  /** The row-number gutter (unscaled) inside leftEdge; leave out to measure the total from the canvas edge. */
  gutter?: number;
  columnGap: number;
  channelPad: number;
  /** Canvas width; 0 or less disables the stretch. */
  availableWidth: number;
  /** Shrink the pattern so every channel fits (fit all channels). */
  fit?: boolean;
  /** Scale when fit is off (the zoom slider; 1 = base font). */
  manualScale?: number;
  /** Largest scale fit may grow to when the channels leave spare width (default 1: shrink only). */
  maxFitScale?: number;
  /** Narrowest each channel's header can be (fitAndStretchChannelWidths headerMinPx). */
  headerMinPx?: readonly number[];
}

export function formatChannelLayout(input: FormatChannelLayoutInput): FormatChannelLayout {
  const { formatChannels, formatColumns, charWidth, leftEdge, gutter = 0, columnGap, channelPad, availableWidth, fit = false, manualScale = 1, maxFitScale = 1, headerMinPx = [] } = input;
  const widths: number[] = [];
  for (const channel of formatChannels) {
    if (channel.hidden) { widths.push(0); continue; }
    const cols = channel.columns ?? formatColumns;
    const contentWidth = cols.reduce((sum, col) => sum + columnChars(col) * charWidth + columnGap, 0) - columnGap;
    widths.push(contentWidth + channelPad);
  }
  const fitted = fitAndStretchChannelWidths(widths, leftEdge, availableWidth, fit, manualScale, maxFitScale, headerMinPx);
  const offsets: number[] = [];
  let x = fitted.leftEdge;
  for (const w of fitted.widths) { offsets.push(x); x += w; }
  return { numChannels: fitted.widths.length, channelOffsets: offsets, channelWidths: fitted.widths, totalChannelsWidth: x - Math.floor(gutter * fitted.scale), fitScale: fitted.scale };
}
