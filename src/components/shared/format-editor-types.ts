/**
 * Format-agnostic pattern editor types.
 *
 * Provides a column-driven abstraction for pattern editing across different file formats.
 * Formats define their columns (note, hex, ctrl) and rendering behavior.
 */

import type { ColumnSpec, PatternSnapshot, ChannelSnapshot, CellSnapshot } from '@engine/renderer/worker-types';
import { resolveColor } from '@components/ui/controlColor';
import { useThemeStore } from '@stores/useThemeStore';
import { formatColumnColor } from '@stores/formatTheme';

export type ColumnType = 'note' | 'hex' | 'ctrl';

/**
 * Definition for a single column in the pattern editor.
 * Drives rendering, keyboard input, and value formatting.
 */
export interface ColumnDef {
  /** Unique key matching properties in FormatCell */
  key: string;
  /** Display label in header (e.g. "Note", "Ins", "Cmd") */
  label: string;
  /** Width in monospace characters (e.g. 3 for "C-4") */
  charWidth: number;
  /** Column step in characters when the full-word header is wider than the data (caretGeometry headerChars). */
  headerChars?: number;
  /** Text color when cell has a value */
  color: string;
  /** Text color when cell is empty */
  emptyColor: string;
  /** Sentinel value marking "empty" (0xFF, 0, etc.) */
  emptyValue: number | undefined;
  /** Column type drives keyboard entry behavior */
  type: ColumnType;
  /** For type='hex': number of hex digits (1, 2, or 4) */
  hexDigits?: number;
  /** Function to format a value for display */
  formatter: (value: number) => string;
  /**
   * For type='hex': typed-text entry replacing hex digits, for a column whose display is not hex (a signed offset).
   * Gets the characters typed so far (a sign and digits, e.g. "+3"); returns the raw value to store, or null when
   * the text is out of range. The format module that owns `formatter` owns this too, so display and entry agree.
   */
  parseTyped?: (text: string) => number | null;
  /** For type='note': the value that means C-0 (default 0). Typing a note writes `noteBase + semitonesAboveC0`. */
  noteBase?: number;
  /** For type='note': the lowest note the format holds, in semitones above C-0 (default 0; JamCracker starts at C-1). */
  noteMin?: number;
  /** For type='note': how many notes the format holds from noteMin upward (default 96). */
  noteCount?: number;
  /**
   * A column that only displays (a derived "meaning" text). The cursor still lands on it, but typing, Delete, clear
   * and paste never write it.
   */
  readOnly?: boolean;
}

/** True when the column with this key may be written (it exists and is not readOnly). */
export function isWritableColumn(cols: readonly ColumnDef[] | undefined, key: string): boolean {
  const col = cols?.find((c) => c.key === key);
  return !!col && !col.readOnly;
}

/**
 * Paste clipboard rows from `startRow` down, writing every cell whose column is writable.
 * Returns how many rows were pasted. The one paste loop for the cursor paste and the channel paste.
 */
export function pasteFormatRows(
  clipboard: readonly Record<string, number>[],
  cols: readonly ColumnDef[] | undefined,
  channelIdx: number,
  startRow: number,
  numRows: number,
  write: OnCellChange,
): number {
  let pasted = 0;
  for (let i = 0; i < clipboard.length; i++) {
    const row = startRow + i;
    if (row >= numRows) break;
    for (const [key, value] of Object.entries(clipboard[i])) {
      if (isWritableColumn(cols, key)) write(channelIdx, row, key, value);
    }
    pasted++;
  }
  return pasted;
}

/** The cell value a typed note (semitones above C-0) becomes in a note column, or null when out of range. */
export function typedNoteValue(col: ColumnDef, semitonesAboveC0: number): number | null {
  const min = col.noteMin ?? 0;
  if (semitonesAboveC0 < min || semitonesAboveC0 >= min + (col.noteCount ?? 96)) return null;
  return (col.noteBase ?? 0) + semitonesAboveC0;
}

/**
 * A single cell in the pattern editor.
 * Maps column keys to their values.
 * Values should match the column's emptyValue when empty.
 */
export type FormatCell = Record<string, number>;

/**
 * A channel (track) of pattern data.
 * Contains sequence of cells (rows) and metadata.
 */
export interface FormatChannel {
  /** Display label (e.g. "CH01:P003" for klystrack) */
  label: string;
  /** Number of rows in this pattern */
  patternLength: number;
  /** Rows of pattern data, indexed by step number */
  rows: FormatCell[];
  /** Native track index (e.g. Hively track pool index) for insert/delete row operations */
  trackIndex?: number;
  /** The step of track `trackIndex` each row shows, null where it shows none (klystrack windows start mid-pattern and loop) */
  trackSteps?: (number | null)[];
  /** Number the gutter shows for row 0 (klystrack numbers song rows, not window rows); the row index when unset */
  firstRowNumber?: number;
  /** Per-channel column override — when set, this channel uses these columns instead of the global formatColumns */
  columns?: ColumnDef[];
  /**
   * When true, this format channel maps to a real tracker-store pattern channel at the same index.
   * Enables mute/solo/collapse/context-menu/color-picker in the channel header.
   * Defaults to false (synthetic/auxiliary channel — label-only header).
   */
  isPatternChannel?: boolean;
  /**
   * Not drawn: width 0 in the layout, no header, no column. The channel stays in
   * the data and keeps its index (an order matrix hides the song channels the
   * pattern grid hides, visibleChannels.ts).
   */
  hidden?: boolean;
  /** Rows drawn with an accent background (an order matrix marks the positions using the selected pattern). */
  highlightRows?: readonly boolean[];
}

/**
 * Change callback for the pattern editor.
 * Called when user modifies a cell. `typed`: a note key wrote it (not paste, transpose or clear), so a format
 * whose editor stores the selected instrument with a typed note can do so.
 */
export type OnCellChange = (
  channelIdx: number,
  rowIdx: number,
  columnKey: string,
  value: number,
  typed?: boolean,
) => void;

/**
 * Per-channel playback row tracking.
 *
 * Some formats (e.g. MusicLine) play channels at independent speeds,
 * so each channel may be at a different row during playback.
 *
 * - `number[]` — per-channel rows (index = channel index)
 * - `number`   — single row applied to all channels (backward compat)
 *
 * When `FormatPatternEditor` receives a `number[]`, it highlights
 * each channel's current row independently during playback.
 */
export type CurrentRowSpec = number | number[];

/**
 * Parse a CSS colour to an RGBA array. A `var(--token)` is resolved against the document first (resolveColor, the
 * app's one token resolver): the worker only understands concrete values. Named colours fall back to neutral gray.
 */
function parseColorToRgba(css: string): [number, number, number, number] {
  const clean = resolveColor(css).replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
      1.0,
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16) / 255,
      parseInt(clean[1] + clean[1], 16) / 255,
      parseInt(clean[2] + clean[2], 16) / 255,
      1.0,
    ];
  }
  // Named color, or a variable that cannot be read — fall back to neutral gray
  return [0.6, 0.6, 0.6, 1.0];
}

/**
 * Convert a ColumnDef (main-thread, has formatter function) to a ColumnSpec
 * (serializable, safe to send to WebGL worker).
 */
export function toColumnSpec(col: ColumnDef): ColumnSpec {
  return {
    charWidth: col.charWidth,
    headerChars: col.headerChars,
    type: col.type === 'note' ? 'note' : 'hex',
    hexDigits: col.hexDigits ?? 2,
    emptyValue: col.emptyValue ?? 0,
    // A format palette, when active, owns the column text colour (same roles as the standard grid).
    color: parseColorToRgba(formatColumnColor(useThemeStore.getState().getCurrentTheme(), col) ?? col.color),
    emptyColor: parseColorToRgba(col.emptyColor),
    ...(col.key === 'instrument' ? { instrument: true as const } : {}),
    ...(col.type === 'note' && col.noteBase !== undefined ? { noteBase: col.noteBase, noteMin: col.noteMin, noteCount: col.noteCount, noteText: noteTextTable(col.formatter) } : {}),
  };
}

const NOTE_TEXT_CACHE = new WeakMap<(value: number) => string, string[]>();
/** The formatter's text for every byte value, built once per formatter (toColumnSpec runs on every UI post). */
function noteTextTable(formatter: (value: number) => string): string[] {
  let t = NOTE_TEXT_CACHE.get(formatter);
  if (!t) { t = Array.from({ length: 256 }, (_, v) => formatter(v)); NOTE_TEXT_CACHE.set(formatter, t); }
  return t;
}

/**
 * Convert FormatChannel[] + ColumnDef[] to a PatternSnapshot for the WebGL worker.
 * Each cell's values are stored in CellSnapshot.params[] (index = column index).
 * The standard note/instrument fields are also populated from FormatCell keys
 * so the renderer can display them without a dedicated column-driven path.
 */
export function formatChannelsToSnapshot(
  channels: FormatChannel[],
  columns: ColumnDef[],
  patternId = 'fmt-0',
): PatternSnapshot {
  // Use pattern channels to determine length; fall back to all channels if none marked
  const patternChannels = channels.filter(c => c.isPatternChannel);
  const lengthSource = patternChannels.length > 0 ? patternChannels : channels;
  const length = lengthSource.length > 0
    ? Math.max(...lengthSource.map(c => c.patternLength))
    : 0;

  const channelSnapshots: ChannelSnapshot[] = channels.map((ch, chIdx) => {
    const chCols = ch.columns ?? columns;
    const rows: CellSnapshot[] = Array.from({ length }, (_, ri) => {
      const cell = ch.rows[ri];
      return {
        note: cell?.note ?? 0,
        instrument: cell?.instrument ?? 0,
        volume: cell?.volume ?? 0,
        effTyp: cell?.command ?? cell?.effTyp ?? 0,
        eff: cell?.data ?? cell?.eff ?? 0,
        effTyp2: 0, eff2: 0,
        ...(ch.highlightRows?.[ri] ? { highlight: true } : {}),
        params: chCols.map(col => {
          const v = cell?.[col.key];
          return v === undefined ? (col.emptyValue ?? 0) : v;
        }),
      };
    });
    return {
      id: `ch-${chIdx}`,
      name: ch.label,
      effectCols: 0,
      rows,
      columnSpecs: ch.columns ? ch.columns.map(toColumnSpec) : undefined,
    };
  });

  const firstRowNumber = channels.find(c => c.firstRowNumber !== undefined)?.firstRowNumber;
  return {
    id: patternId,
    length,
    channels: channelSnapshots,
    ...(firstRowNumber ? { rowNumbers: Array.from({ length }, (_, i) => firstRowNumber + i) } : {}),
  };
}

/** The song positions before and after the one a format pattern view shows, drawn as dimmed read-only ghost rows. */
export interface FormatGhostChannels {
  prev: FormatChannel[];
  next: FormatChannel[];
}

/**
 * Prev/next position channels from the view's own per-position builder, wrapping like the classic ghost rows
 * (before the first position is the last, after the last is the first). Undefined for an empty song.
 */
export function adjacentFormatPositions(
  pos: number,
  count: number,
  build: (pos: number) => FormatChannel[],
): FormatGhostChannels | undefined {
  if (count < 1) return undefined;
  return { prev: build((pos - 1 + count) % count), next: build((pos + 1) % count) };
}

/**
 * Worker patterns for a format view: the shown position at index 0, then next, then prev, so the renderer's ghost
 * lookup (index + 1, and index - 1 wrapping to the last pattern) finds them.
 */
export function formatPatternSnapshots(
  channels: FormatChannel[],
  columns: ColumnDef[],
  ghosts?: FormatGhostChannels,
): PatternSnapshot[] {
  const current = formatChannelsToSnapshot(channels, columns);
  if (!ghosts) return [current];
  return [
    current,
    formatChannelsToSnapshot(ghosts.next, columns, 'fmt-next'),
    formatChannelsToSnapshot(ghosts.prev, columns, 'fmt-prev'),
  ];
}
