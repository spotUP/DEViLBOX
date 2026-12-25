/**
 * Which cell of which pattern stands where in the pattern grid. The one owner of that arithmetic: TrackerGLRenderer
 * and TrackerCanvas2DRenderer both ask it, so a song shows the same rows with and without WebGL2.
 *
 * The grid is drawn in lines `line` = shared row number, counted on into the patterns before (< 0) and after. A
 * channel usually shows the shared row of the line; a channel with its own play row (playback.channelRows, TFMX
 * voices) shows its own rows at the edit bar, and rows of unequal height (rowHeights.ts) stand at their exact tick.
 */
import { columnBarRow, editBarRow, editRowWindow } from '@/lib/tracker/editRowAnchor';
import { rowsHeight, rowTop, textLaneLeft, unitsAtRow } from '@/lib/tracker/rowHeights';
import { shownLaneEffectColumns } from '@/lib/tracker/shownEffectColumns';
import { noteColGroupWidth } from '@/lib/tracker/caretGeometry';
import { effectCellWidth } from '@/lib/tracker/effectNotation';
import { mixBlockWidth } from '@/lib/tracker/mixColumns';
import { td3FlagBlockWidth } from '../td3Step';
import type { ChannelSnapshot, PatternSnapshot, TrackerRenderInput, UIStateSnapshot } from './worker-types';

export interface GridFrame {
  pattern: PatternSnapshot;
  /** The patterns shown before and after the drawn one (ghost rows). */
  prevGhost: PatternSnapshot | null;
  nextGhost: PatternSnapshot | null;
  showGhost: boolean;
  isPlaying: boolean;
  playRow: number;
  /** Row at the edit bar: the play row, or the cursor's when stopped. */
  currentRow: number;
  /** Shared row shown as current: the one inside the bar, not the one sliding out of it. */
  barRow: number;
  channelRows: number[] | undefined;
  smoothOffset: number;
  rowH: number;
  height: number;
  centerLineTop: number;
  /** Shared rows in view: first line and the line after the last. */
  firstLine: number;
  endLine: number;
  /** Channels with rows of unequal height; null when there are none. */
  varChannels: boolean[] | null;
  /** Extra lines to run through each side: more rows of unequal height can be in view than shared rows. */
  widen: number;
}

export function gridFrame(
  { patterns, currentPatternIndex, cursor, playback, ui }: TrackerRenderInput,
  pattern: PatternSnapshot, height: number, rowH: number, referenceHeight: number, smoothOffset: number,
): GridFrame {
  const { isPlaying, row: playRow } = playback;
  const base = isPlaying ? playback.patternIndex : currentPatternIndex;
  const prevGhost = base - 1 >= 0 ? patterns[base - 1] : patterns[patterns.length - 1] ?? null;
  const nextGhost = base + 1 < patterns.length ? patterns[base + 1] : patterns[0] ?? null;
  const currentRow = isPlaying ? playRow : cursor.rowIndex;
  const { centerLineTop, topLines, visibleLines } = editRowWindow(height, rowH, referenceHeight);
  let varChannels: boolean[] | null = null;
  for (let ch = 0; ch < pattern.channels.length; ch++) {
    if (pattern.channels[ch]?.rowTops || prevGhost?.channels[ch]?.rowTops || nextGhost?.channels[ch]?.rowTops) {
      (varChannels ??= new Array<boolean>(pattern.channels.length).fill(false))[ch] = true;
    }
  }
  return {
    pattern, prevGhost, nextGhost, showGhost: !!ui.showGhostPatterns, isPlaying, playRow, currentRow,
    barRow: editBarRow(currentRow, smoothOffset, rowH), channelRows: playback.channelRows, smoothOffset, rowH, height,
    centerLineTop, firstLine: currentRow - topLines, endLine: currentRow - topLines + visibleLines,
    varChannels, widen: varChannels ? visibleLines : 0,
  };
}

/** Top edge of a line on screen. */
export const lineTop = (f: GridFrame, line: number): number => f.centerLineTop + (line - f.currentRow) * f.rowH - f.smoothOffset;

/** The shared row of a line. */
export interface SharedRow {
  line: number;
  source: PatternSnapshot;
  row: number;
  ghost: boolean;
  /** The line holds a row of the pattern, or of the ghost before or after it. */
  exists: boolean;
  y: number;
  inView: boolean;
}

/** Fills `out` (reused: this runs for every line of every frame). */
export function sharedRow(f: GridFrame, line: number, out: SharedRow): void {
  const { pattern } = f;
  out.line = line;
  out.row = line;
  out.source = pattern;
  out.exists = true;
  out.ghost = line < 0 || line >= pattern.length;
  if (out.ghost) {
    const gp = line < 0 ? f.prevGhost : f.nextGhost;
    out.row = line < 0 ? (gp?.length ?? 0) + line : line - pattern.length;
    if (!f.showGhost || !gp || out.row < 0 || out.row >= gp.length) out.exists = false;
    else out.source = gp;
  }
  out.y = lineTop(f, line);
  out.inView = out.exists && line >= f.firstLine && line < f.endLine && out.y + f.rowH >= 0 && out.y <= f.height;
}

/** One channel's cell on a line. */
export interface PlacedCell {
  chan: ChannelSnapshot;
  source: PatternSnapshot;
  row: number;
  ghost: boolean;
  /** Top of the cell, and of its text: a channel on its own play row slides its text by its own fraction. */
  cellY: number;
  textY: number;
  /** The line shown as current in this channel. */
  barLine: number;
  /** The channel's own fractional play row, -1 = it follows the shared row. */
  playRow: number;
  /** Placed by rows of unequal height. */
  unequal: boolean;
}

/** Places channel `ch`'s cell of the line in `shared` into `out`; false = nothing is drawn there. */
export function placeCell(f: GridFrame, shared: SharedRow, ch: number, out: PlacedCell): boolean {
  const { pattern, rowH } = f;
  const { line } = shared;
  const ownRows = pattern.channels[ch]?.ownRows;
  // A channel with its own play row (TFMX voices) shows its own rows at the center line.
  const playRow = f.isPlaying && (shared.source === pattern || ownRows !== undefined) ? f.channelRows?.[ch] ?? -1 : -1;
  // The row may be fractional: whole rows pick the cell, the fraction slides the text, so the
  // column scrolls smoothly on its own clock (the shared smoothOffset is undone for it).
  const whole = Math.floor(playRow);
  const ownPlay = playRow >= 0 && ownRows !== undefined;
  // Rows of unequal height: while its own rows play, and when no play row drives the column (stopped).
  const unequal = f.varChannels !== null && f.varChannels[ch] && (ownPlay || playRow < 0);
  if (!unequal && !shared.inView) return false;
  if (!ownPlay && !shared.exists) return false;
  let { source, row, ghost } = shared;
  if (ownPlay) {
    // A column with its own rows (ChannelSnapshot.ownRows) runs through them by itself: its own play row is
    // at the center line, and where its own rows end the pattern before or after goes on, in that column only.
    const own = line + whole - f.playRow;
    ghost = own < 0 || own >= ownRows;
    if (ghost && !f.showGhost) return false;
    const gp = own < 0 ? f.prevGhost : own >= ownRows ? f.nextGhost : pattern;
    if (!gp) return false;
    source = gp;
    row = own < 0 ? (gp.channels[ch]?.ownRows ?? gp.length) + own : own >= ownRows ? own - ownRows : own;
  } else if (playRow >= 0) row += whole - f.playRow;
  const chan = source.channels[ch];
  if (!chan) return false;
  // An empty row that has no room for its dashes (rowHeights.ts placeTextLanes): no text.
  if (chan.rowLanes?.[row] === -1) return false;
  // Rows past a column's own rows are padding to the pattern's length: nothing is there.
  if (row < 0 || row >= (chan.ownRows ?? Infinity) || !chan.rows[row]) return false;

  let cellY = shared.y;
  let textY = playRow >= 0 ? shared.y + f.smoothOffset - (playRow - whole) * rowH : shared.y;
  if (unequal) {
    const curTops = pattern.channels[ch]?.rowTops;
    const curRows = ownPlay ? ownRows : pattern.length;
    const before = ownPlay ? line + whole - f.playRow < 0 : line < 0;
    // Top of the cell in row units from the top of the playing pattern's column.
    const top = !ghost ? rowTop(curTops, row)
      : before ? rowTop(chan.rowTops, row) - (ownPlay ? rowsHeight(chan.rowTops, chan.ownRows ?? source.length) : rowTop(chan.rowTops, source.length))
      : (ownPlay ? rowsHeight(curTops, curRows) : rowTop(curTops, curRows)) + rowTop(chan.rowTops, row);
    // The play position runs through the true row lengths, so the column moves at one speed per tick.
    const at = ownPlay ? unitsAtRow(curTops, playRow) : rowTop(curTops, f.currentRow);
    cellY = f.centerLineTop - (ownPlay ? 0 : f.smoothOffset) + (top - at) * rowH;
    // Text is always one full row high at the row's exact tick (rowHeights.ts); it is never squeezed.
    if (cellY + rowH < 0 || cellY > f.height) return false;
    textY = cellY;
  }
  out.chan = chan;
  out.source = source;
  out.row = row;
  out.ghost = ghost;
  out.cellY = cellY;
  out.textY = textY;
  // The column slides by its own fraction, so its bar row comes from that fraction too: on the
  // shared one the highlight hopped between the row in the bar and its neighbour.
  out.barLine = columnBarRow(f.playRow, playRow, f.barRow);
  out.playRow = playRow;
  out.unequal = unequal;
  return true;
}

/** Width of a fixed-column cell that draws `effectCols` effect columns; its mix columns are the last part. */
export function cellContentWidth(cw: number, vis: UIStateSnapshot['columnVisibility'], chan: ChannelSnapshot | undefined, effectCols: number): number {
  return noteColGroupWidth(cw, vis.volume !== false, chan?.instrumentDigits) * (chan?.noteCols ?? 1)
    + effectCols * effectCellWidth(cw, chan?.effectNotation)
    + (vis.flag1 || vis.flag2 || vis.flag3 || vis.flag4 ? td3FlagBlockWidth(cw) : 0)
    + (vis.probability ? cw * 2 + 4 : 0)
    + (chan?.rows[0]?.ornament !== undefined ? cw + 4 : 0) + mixBlockWidth(cw, vis);
}

/** Where a channel's text column is, from the channel's left edge, and the effect columns it draws of its own. */
export interface TextColumn { left: number; width: number; effectCols: number; ownEffectCols: number }

/**
 * The text column of `row` (ChannelData.rowLanes) in a channel `width` wide whose layout shows `shown` effect
 * columns: as wide as the effect columns it draws (ChannelData.laneEffectCols, rowHeights.ts textLaneLeft).
 */
export function textColumnOfRow(cw: number, vis: UIStateSnapshot['columnVisibility'], chan: ChannelSnapshot, row: number, shown: number, width: number): TextColumn {
  const lanes = chan.textLanes ?? 1;
  const own = chan.effectCols ?? 2;
  if (lanes <= 1 || chan.collapsed) return { left: 0, width, effectCols: shown, ownEffectCols: own };
  const lane = Math.max(0, chan.rowLanes?.[row] ?? 0);
  const laneCols = shownLaneEffectColumns(chan.laneEffectCols, shown);
  const content = cellContentWidth(cw, vis, chan, shown);
  const effW = effectCellWidth(cw, chan.effectNotation);
  const left = textLaneLeft(lane, lanes, laneCols, shown, content, effW, width);
  return {
    left, width: textLaneLeft(lane + 1, lanes, laneCols, shown, content, effW, width) - left,
    effectCols: laneCols?.[lane] ?? shown, ownEffectCols: chan.laneEffectCols?.[lane] ?? own,
  };
}
