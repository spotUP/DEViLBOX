/**
 * Top edge of the edit row (the row the cursor or playhead sits on) inside the
 * pattern grid, in px. The one owner of that position: renderers, the worker's
 * hit test and the editor's overlays all call it.
 *
 * With no dub deck open the row sits at the vertical centre of the grid. The
 * deck takes its height from the editor column, so `height` shrinks while
 * `referenceHeight` (grid height + deck height, the height the grid has with the
 * deck closed) stays put: the row keeps its deck-closed screen position and the
 * rows below it are cropped first. Once the deck reaches the row, the row pins
 * to the bottom edge of the grid instead of being cropped away.
 */
/** Unscaled row height, in logical px, of a grid drawn at tracker zoom 1 (the read-only views always). */
export const BASE_ROW_HEIGHT = 24;

export function editRowTop(height: number, rowH: number, referenceHeight: number = height): number {
  return Math.min(Math.floor(referenceHeight / 2) - rowH / 2, height - rowH);
}

/**
 * Centralise cursor off: the cursor moves over the grid and the grid scrolls only when it would leave
 * it. `topRow` is the first row shown before the move. `referenceHeight` is the value that makes
 * `editRowTop` put the edit row on the cursor's row, so every reader of the anchor stays unchanged.
 */
export function freeCursorAnchor(
  cursorRow: number,
  topRow: number,
  height: number,
  rowH: number,
): { topRow: number; referenceHeight: number } {
  const visible = Math.max(1, Math.floor(height / rowH));
  const top = Math.max(0, Math.min(cursorRow, Math.max(topRow, cursorRow - visible + 1)));
  return { topRow: top, referenceHeight: (2 * (cursorRow - top) + 1) * rowH };
}

/**
 * Rows to lay out around the edit row: `topLines` above it and `visibleLines`
 * in all, enough to fill the grid from its top edge to its bottom edge
 * (plus one row of slack each side for the sub-row scroll offset).
 */
export function editRowWindow(
  height: number,
  rowH: number,
  referenceHeight: number = height,
): { centerLineTop: number; topLines: number; visibleLines: number } {
  const centerLineTop = editRowTop(height, rowH, referenceHeight);
  const topLines = Math.max(0, Math.ceil(centerLineTop / rowH)) + 1;
  const visibleLines = topLines + Math.ceil((height - centerLineTop) / rowH) + 1;
  return { centerLineTop, topLines, visibleLines };
}

/**
 * The row to highlight as current: the one lying most inside the edit bar. Row `r` is drawn at
 * `barTop + (r - playRow) * rowH - smoothOffset`, so with sub-row scrolling the play row itself
 * slides up to a full row above the bar before the next one takes over; the nearest row is never
 * more than half a row off it.
 */
export function editBarRow(playRow: number, smoothOffset: number, rowH: number): number {
  return playRow + Math.round(smoothOffset / rowH);
}

/**
 * `editBarRow` for a column that plays its own fractional row `chPlayRow` (TFMX) in a view on
 * `playRow`: the column slides by its own fraction, so its bar row is rounded from that fraction,
 * not from the view's. `barRow` (the view's) for a column with no row of its own (< 0).
 */
export function columnBarRow(playRow: number, chPlayRow: number, barRow: number): number {
  return chPlayRow >= 0 ? editBarRow(playRow, chPlayRow - Math.floor(chPlayRow), 1) : barRow;
}

/**
 * The edit bar in CSS px of the grid element, as the renderer draws it. The
 * renderer lays the grid out in logical px (every length divided by `scale`)
 * and draws it `scale` times larger, so the bar's screen edges are the logical
 * edges times `scale`. `rowHeightPx` is the on-screen row height. Overlays that
 * must line up with the bar (the channel meters) take their edges from here.
 */
export function editRowBand(
  height: number,
  rowHeightPx: number,
  referenceHeight: number = height,
  scale: number = 1,
): { top: number; bottom: number } {
  const top = editRowTop(height / scale, rowHeightPx / scale, referenceHeight / scale) * scale;
  return { top, bottom: top + rowHeightPx };
}

/** Rows the note glow takes to fade out after leaving the edit bar. */
export const GLOW_TRAIL_ROWS = 3;

/**
 * Note glow (0..1) of a row `behind` rows above the play row (the row heard now), `since` rows of play
 * time after it stopped sounding. The play row is white from the moment it sounds; a row that has played
 * fades from 1 to 0 over `GLOW_TRAIL_ROWS` rows on a smoothstep, so it leaves white and lands on its own
 * colour without a kink. The same in every look: TrackerGLRenderer lifts a look's own row text colour
 * toward white by this.
 */
export function noteGlow(behind: number, since: number): number {
  if (behind < 0) return 0;
  if (behind === 0) return 1;
  const x = Math.min(Math.max(since / GLOW_TRAIL_ROWS, 0), 1);
  return 1 - x * x * (3 - 2 * x);
}

/** Row length (ms) the glow fades by until two rows have been timed: speed 6 at 125 BPM. */
const GLOW_DEFAULT_ROW_MS = 120;

/**
 * Note-glow clock on monotonic time (ms, performance.now). Engines report whole rows a few ms to a frame
 * late and their sub-row progress clamps at 1 or resets while a report is late, so a fade driven by that
 * progress stalled and jumped at every row end. This clock keeps when each heard row started and fades by
 * real time since, so the trail moves every drawn frame and never goes back.
 */
export function createGlowClock(): {
  /** Feed the heard row (and its pattern) on every drawn frame. */
  update(row: number, pattern: number, now: number): void;
  /** Rows of play time since the row `behind` rows above the heard row stopped sounding (Infinity if not heard). */
  since(behind: number, now: number): number;
} {
  let lastRow = -1;
  let lastPattern = -1;
  let rowMs = 0;
  // Play time in rows, only ever advanced: a new row length speeds or slows the fade from now on but never
  // rescales time already passed, so a trail can not brighten again when a late report changes rowMs.
  let clock = 0;
  let clockAt = 0;
  // starts[k]: play time (rows) when the row k rows above the heard row started; starts[0] = the heard row.
  const starts: number[] = [];
  let lastStartMs = 0;
  const playTime = (now: number): number => clock + Math.max(0, now - clockAt) / (rowMs || GLOW_DEFAULT_ROW_MS);
  return {
    update(row, pattern, now) {
      clock = playTime(now);
      clockAt = Math.max(clockAt, now);
      if (row === lastRow && pattern === lastPattern) return;
      // Only a plain one-row step continues the trail; a seek, loop or pattern change starts it over.
      if (row === lastRow + 1 && pattern === lastPattern && starts.length > 0) {
        const dt = now - lastStartMs;
        if (dt > 5 && dt < 2000) rowMs = rowMs > 0 ? rowMs * 0.8 + dt * 0.2 : dt;
        starts.unshift(clock);
        if (starts.length > GLOW_TRAIL_ROWS + 2) starts.length = GLOW_TRAIL_ROWS + 2;
      } else {
        starts.length = 0;
        starts.push(clock);
      }
      lastStartMs = now;
      lastRow = row;
      lastPattern = pattern;
    },
    since(behind, now) {
      // The row must have been heard from its start (starts[behind]); it stopped when the next one began.
      if (behind < 1 || starts[behind] === undefined) return Infinity;
      return playTime(now) - starts[behind - 1];
    },
  };
}

/** Grid note value of a note-off; it ends a note, so it does not light the cell. */
const NOTE_OFF = 97;

/**
 * Whether a channel's cell holds a note that sounds on its row, the only thing note glow may light.
 * Effect, volume or instrument data alone never glow. Format columns (`columns` + `params`): any
 * non-empty note column; fixed columns: any note column with a note other than note-off.
 */
export function cellGlows(
  cell: { note?: number; extraNotes?: readonly { note?: number }[]; params?: readonly number[] },
  columns?: readonly { type: string; emptyValue: number }[] | null,
): boolean {
  if (columns && cell.params) {
    return columns.some((c, i) => c.type === 'note' && (cell.params![i] ?? c.emptyValue) !== c.emptyValue);
  }
  const sounds = (n: number | undefined) => !!n && n !== NOTE_OFF;
  return sounds(cell.note) || !!cell.extraNotes?.some((x) => sounds(x.note));
}

type RGBA = [number, number, number, number];

/**
 * Text colour of a cell lit by note glow `t` (0 = own colour, 1 = white). A format look's row text
 * colour (`cursorRowText` on the bar row, its `grad` elsewhere) replaces the cell colour first, so a lit
 * note on the bar is white in every look and unlit cells keep the look's colour.
 */
export function glowTextColor(cell: RGBA, rowText: RGBA | null, t: number): RGBA {
  const c = rowText ?? cell;
  if (t <= 0) return c;
  if (t >= 1) return [1, 1, 1, c[3]];
  return [c[0] + (1 - c[0]) * t, c[1] + (1 - c[1]) * t, c[2] + (1 - c[2]) * t, c[3]];
}
