/**
 * Shared types for OffscreenCanvas worker communication.
 * These are pure data types (no React, no Zustand) that can be used in both
 * the main thread and worker threads.
 */

import type { NoteColumnCell } from '@/lib/tracker/noteColumns';
import type { EffectNotation } from '@/lib/tracker/effectNotation';
import type { ClockAnchor } from '../audioLatency';

// ─── Theme snapshot ──────────────────────────────────────────────────────────

export interface ThemeSnapshot {
  accent: string;
  accentSecondary: string;
  accentGlow: string;
  rowCurrent: string;   // solid bar on the edit row
  rowBevel?: { light: string; dark: string; topRight?: boolean }; // raised edge of that bar in a bevelled look (topRight: light from the top right); unset = flat
  bg: string;
  rowNormal: string;
  rowHighlight: string;
  rowSecondaryHighlight: string;
  border: string;
  trackerBorder: string;
  textNote: string;
  textNoteActive: string;
  textMuted: string;
  textInstrument: string;
  textVolume: string;
  textEffect: string;
  // Format-theme palette roles; unset = the colour used before them (see formatTheme.ts themeSnapshot)
  instrumentColors?: Record<number, [string, string]>; // instrument id -> [note text, instrument digits]; unset = themed (hooks/useInstrumentCategoryColor)
  cursorBg?: string;          // caret + field outline; else accent
  cursorText?: string;        // glyphs under the caret; else the cell's own colour
  cursorRowText?: string;     // all text on the current row; else each cell's own colour
  textEffectParam?: string;   // effect parameter digits; else textEffect
  font?: { family: string; sizePx: number; cellPx: number; rowPx?: number; url?: string; big?: { family: string; url: string } }; // bitmap grid font in layout units (cellPx: its native glyph px); else the renderer's own. big: redrawn face for glyph scale 2
  cursorOutline?: boolean;    // caret is an outline box with no fill
  lineNumber: string;
  lineNumberHighlight: string;
  lineNumberBg?: string;      // row number column on every row but the current one; else the row colour
  rowNumber?: 'hex2' | 'dec2' | 'dec3' | 'hex4'; // row number format of a design card; else the user's hex/decimal setting
  rowGrad?: readonly string[];         // text colour per row by distance from the current row: the middle entry sits on it, the ends repeat
  selection: string;
  bookmark: string;
}

// ─── Pattern data snapshot (serializable) ────────────────────────────────────

export interface CellSnapshot {
  note: number;
  instrument: number;
  volume: number;
  effTyp: number;
  eff: number;
  effTyp2: number;
  eff2: number;
  effTyp3?: number;  eff3?: number;
  effTyp4?: number;  eff4?: number;
  effTyp5?: number;  eff5?: number;
  effTyp6?: number;  eff6?: number;
  effTyp7?: number;  eff7?: number;
  effTyp8?: number;  eff8?: number;
  /** Note columns 2 and up; index 0 is column 2. */
  extraNotes?: NoteColumnCell[];
  flag1?: number;
  flag2?: number;
  flag3?: number;
  flag4?: number;
  probability?: number;
  ornament?: number;
  mixPan?: number;
  sendA?: number;
  sendB?: number;
  params?: number[];
  /** Drawn with an accent background (format order matrix: position uses the selected pattern). */
  highlight?: boolean;
}

export interface ChannelSnapshot {
  id: string;
  name?: string;
  color?: string;
  muted?: boolean;
  solo?: boolean;
  collapsed?: boolean;
  effectCols: number; // from channelMeta.effectCols, default 2
  /** from channelMeta.effectNotation: 'furnace' draws each effect as 4 hex chars (code + value). */
  effectNotation?: EffectNotation;
  /** 'named' notation: the text of each effect column's cells, [column][row] ('' = empty), from lib/tracker/namedEffectColumn. */
  effectTexts?: string[][];
  noteCols?: number;  // from channelMeta.noteCols, default 1
  /** from channelMeta.noteColDelay: note columns 2 and up draw their delay where the volume would be. */
  noteColDelay?: boolean;
  /** from channelMeta.volumeHex: the volume field draws as a plain hex byte (any value). */
  volumeHex?: boolean;
  /** from channelMeta.instrumentDigits: width of the instrument column in digits (default 2). */
  instrumentDigits?: number;
  rows: CellSnapshot[];
  /** ChannelData.ownRows: rows of the channel's own pattern; `rows` past it are padding and are not drawn. */
  ownRows?: number;
  /** Rows whose top edge is a border of the lane's own pattern (SunVox, sunVoxPatternEdges); `length` = below the last row. */
  patternEdges?: number[];
  /** ChannelData.rowTops: rows of unequal height (src/lib/tracker/rowHeights.ts). */
  rowTops?: number[];
  /** ChannelData.rowLanes / textLanes: the text column of each own row, and how many the channel is wide. */
  rowLanes?: number[];
  textLanes?: number;
  /** ChannelData.laneEffectCols: effect columns each text column draws. */
  laneEffectCols?: number[];
  /** Per-channel column specs — overrides global ui.columns when present */
  columnSpecs?: ColumnSpec[];
}

export interface PatternSnapshot {
  id: string;
  length: number;
  channels: ChannelSnapshot[];
  /** Row number shown in the gutter and used for highlights, per row (a DJ deck's joined pattern, the SunVox song line); the row index when absent. */
  rowNumbers?: number[];
}

// ─── Cursor / selection ───────────────────────────────────────────────────────

export interface CursorSnapshot {
  rowIndex: number;
  channelIndex: number;
  columnType: string;
  digitIndex: number;
  noteColumnIndex?: number;
}

export interface SelectionSnapshot {
  startChannel: number;
  endChannel: number;
  startRow: number;
  endRow: number;
  columnTypes?: string[];
}

// ─── UI state ─────────────────────────────────────────────────────────────────

export interface ColumnVisibility {
  /** false = no volume slot (format without a volume column, or hidden by the user); undefined = shown. */
  volume?: boolean;
  flag1: boolean;
  flag2: boolean;
  flag3?: boolean;
  flag4?: boolean;
  probability: boolean;
  mixPan?: boolean;
  sendA?: boolean;
  sendB?: boolean;
}

export interface UIStateSnapshot {
  useHex: boolean;
  blankEmpty: boolean;
  showGhostPatterns: boolean;
  columnVisibility: ColumnVisibility;
  trackerVisualBg: boolean;
  recordMode: boolean;
  rowHeight: number;           // Derived from trackerZoom (80-200%)
  rowHighlightInterval: number; // Every N rows gets a highlight color
  rowSecondaryHighlightInterval: number; // Every M rows gets a stronger highlight (bar lines)
  /** Draw the bar on the current row (absent = drawn). */
  currentRowHighlight?: boolean;
  showBeatLabels: boolean;     // Show beat.tick format in line number gutter
  /** Also draw the row number at each channel's left edge (format ui perChannelRowNumbers). */
  perChannelRowNumbers?: boolean;
  noteDisplayOffset: number;   // Semitones to add to note for display (e.g. -12 for MOD)
  columns?: ColumnSpec[];      // When present, renderer uses column-driven path instead of fixed Note/Inst/Vol/Eff
  /** The song's layout id: a format with its own effect numbers (flowRules.ts nativeFlowOf) breaks a pattern by them. */
  flowFormatId?: string;
  bookmarks: number[];         // Sorted bookmarked row indices
  /** Auto Dub part tints (lib/dub/partTints): pattern index -> flat [row, channel, lengthRows, DUB_PART_PALETTE index (echo lanes: the lighter half), ...]; absent when Auto Dub is off. */
  partTints?: Record<number, number[]>;
  /** Per channel: its role colour (effectiveChannelColor with no own colour); a channel's own colour wins. Absent when Channel Role Colors is off. */
  roleColors?: (string | undefined)[];
}

// ─── Column specification ────────────────────────────────────────────────────

export interface ColumnSpec {
  charWidth: number;
  /** Column step in characters when the header is wider than the data (caretGeometry columnChars). */
  headerChars?: number;
  type: 'note' | 'hex';
  hexDigits: number;
  emptyValue: number;
  color: [number, number, number, number];
  emptyColor: [number, number, number, number];
  /** The instrument-number column (ColumnDef key 'instrument'): drawn in the darker digits shade under Instrument Colors. */
  instrument?: true;
  /** type 'note': the value meaning C-0 on the column's own scale (ColumnDef.noteBase); absent = grid note values. */
  noteBase?: number;
  /** type 'note': the column's pitch range in semitones above C-0 (ColumnDef.noteMin / noteCount). */
  noteMin?: number;
  noteCount?: number;
  /** type 'note' with noteBase: the column formatter's text per value 0..255, for the non-pitch values. */
  noteText?: string[];
}

// ─── Channel layout ───────────────────────────────────────────────────────────

export interface ChannelLayoutSnapshot {
  offsets: number[]; // X offset for each channel (logical pixels)
  widths: number[];  // Width of each channel (logical pixels)
  totalWidth: number;
  /** Effect columns drawn per channel when the others are folded (shownEffectColumns.ts); absent: every channel draws all of its own. */
  effectCols?: number[];
}

// ─── Worker messages (main thread → worker) ───────────────────────────────────

/**
 * Everything that shapes the grid, posted once per React commit so the worker
 * tweens toward one settled target (see layoutTween.ts). Sizes in canvas (CSS)
 * px; `scale` is the fit-all-channels pattern scale (<= 1).
 */
export interface LayoutMsg {
  type: 'layout';
  w: number;
  h: number;
  /** Grid height with the dub deck closed (`h` + the deck's height); see editRowTop. */
  referenceH: number;
  dpr: number;
  scale: number;
  uiState: UIStateSnapshot;
  channelLayout: ChannelLayoutSnapshot;
}

export type TrackerWorkerMsg =
  | {
      type: 'cover';
      /** A song-load overlay sits over the editor: a channel-count fade waits at 0 until this is false. */
      covered: boolean;
    }
  | {
      type: 'init';
      canvas: OffscreenCanvas;
      dpr: number;
      width: number;
      height: number;
      /** Grid height with the dub deck closed; `height` when absent. */
      referenceHeight?: number;
      theme: ThemeSnapshot;
      uiState: UIStateSnapshot;
      patterns: PatternSnapshot[];
      currentPatternIndex: number;
      cursor: CursorSnapshot;
      selection: SelectionSnapshot | null;
      channelLayout: ChannelLayoutSnapshot;
      /** Pattern scale at init (see the 'layout' message); 1 when absent. */
      scale?: number;
      /** `prefers-reduced-motion: reduce` at mount: layout changes snap instead of tweening. */
      reducedMotion?: boolean;
    }
  | {
      type: 'patterns';
      /** Absent when only currentPatternIndex changed: the worker keeps the patterns it has. */
      patterns?: PatternSnapshot[];
      currentPatternIndex: number;
      /** The channel layout of these patterns follows: keep the old picture until it arrives (layoutHold.ts). */
      awaitLayout?: boolean;
    }
  | { type: 'scroll'; x: number }
  /** `referenceH`: where the edit row sits when the cursor moves over the grid (freeCursorAnchor); absent = unchanged. */
  | { type: 'cursor'; cursor: CursorSnapshot; referenceH?: number }
  | { type: 'selection'; selection: SelectionSnapshot | null }
  | {
      type: 'playback';
      row: number;
      smoothOffset: number;
      patternIndex: number;
      isPlaying: boolean;
      /** Song order position (0-based). Updates on D00/Bxx even when patternIndex stays the same. */
      songPosition?: number;
      /** Per-channel play rows (TFMX): each channel's text scrolls on its own row; -1 = follow row. */
      channelRows?: number[];
    }
  | LayoutMsg
  | { type: 'theme'; theme: ThemeSnapshot }
  | { type: 'dragOver'; cell: { channelIndex: number; rowIndex: number } | null }
  | { type: 'previewCells'; preview: PatternPreviewSnapshot | null }
  /** Automation lanes drawn behind the notes. Posted when curves, patterns or a chosen lane change, never per frame. */
  | { type: 'lanes'; lanes: TrackerLanesSnapshot | null }
  /** The fresh canvas a 'need-canvas' reply asked for. */
  | { type: 'canvas'; canvas: OffscreenCanvas }
  | { type: 'hitTest'; id: number; relX: number; relY: number };

/** Cells a pending Voice to Notes take writes on one channel of the current pattern; drawn as ghost notes. note 0 = empty row of the span, 97 = note-off. */
export interface PatternPreviewSnapshot { channelIndex: number; startRow: number; notes: number[] }

/** One drawn automation lane of one channel of one pattern. */
export interface LaneSnapshot {
  parameter: string;
  /** Lane colour as CSS hex (Canvas2D) and as 0..1 red, green, blue (WebGL). */
  color: string;
  rgb: [number, number, number];
  /** Stripe of bars: one value per row, 0..1 (lib/automation/laneBars.ts laneBarData). */
  bars?: Float32Array;
  /** Stripe of bars: per row BAR_HELD, BAR_SLIDE or BAR_SET (laneRects.ts). */
  kinds?: Uint8Array;
}
/** The drawn lanes of one channel: the chosen one is a fill behind the notes, the others thin lines (null = only held lanes, all lines). */
export interface ChannelLanesSnapshot {
  chosen: LaneSnapshot | null;
  others: LaneSnapshot[];
  /** The chosen lane is being edited: the channel's note text dims, the other lanes are not drawn. */
  dimText?: boolean;
  /** Parameter of the lane under the pointer: drawn at full strength. */
  strong?: string;
  /** Song lane only: width of its column in canvas pixels, ending at the first channel's left edge. */
  width?: number;
  /**
   * Channels only: one stripe of bars per lane of the channel, at the channel's right edge, in the
   * same order in every pattern (null = that lane has no points in this pattern). `chosen` and
   * `others` are then unused: nothing is drawn behind the notes.
   */
  stripes?: (LaneSnapshot | null)[];
  /**
   * Amiga Hybrid, bar view: one bar column per knob of the track, drawn in the knob column (effect
   * column 0) in place of its codes, in the same order in every pattern (null = no command here).
   */
  knobBars?: (LaneSnapshot | null)[];
}
/** Pattern id -> per channel index its lanes (null = none). Only patterns and channels with a drawn lane are present. */
export type TrackerLanesSnapshot = Record<string, (ChannelLanesSnapshot | null)[]>;
/** Key of a pattern's song lane (channel -1) in TrackerLanesSnapshot: a one-entry list beside the channel lists. */
export const songLaneKey = (patternId: string): string => `${patternId}/song`;

// ─── Worker replies (worker → main thread) ────────────────────────────────────

export type TrackerWorkerReply =
  | { type: 'ready' }
  | { type: 'booting' }
  /** A frame at this CSS size (px) was just drawn: the main thread sizes the canvas box to it only now, so the
   *  browser never scales an old-size bitmap into a new-size box (text stretched during a panel resize).
   *  `bg` is the grid background of that frame: the edge-fade overlay takes its colour from it, so the overlay
   *  changes look with the grid and never before it. */
  | { type: 'drawn'; w: number; h: number; bg: string }
  /** WebGL is gone for good and its canvas cannot turn 2D: answer with a 'canvas' message (workers/patternRenderer.ts). */
  | { type: 'need-canvas' }
  | { type: 'webgl-unsupported' }
  | { type: 'error'; message: string }
  | { type: 'diag'; stage: string }
  | {
      type: 'click';
      row: number;
      channel: number;
      columnType: string;
      screenX: number;
      screenY: number;
    }
  | {
      type: 'hitTestResult';
      id: number;
      row: number;
      channel: number;
      columnType: string;
    }
  | { type: 'hitTestMiss'; id: number };

// ═══════════════════════════════════════════════════════════════════════════════
// DJ Worker Types
// ═══════════════════════════════════════════════════════════════════════════════

// ─── Shared DJ color snapshots ───────────────────────────────────────────────

export interface DeckColors {
  bg: string;
  bgSecondary: string;
  bgTertiary: string;
  border: string;
  /** The deck's identity colour (src/lib/deckIdentity.ts), resolved on the main thread. */
  deckAccent: string;
}

export interface DeckColorsExt extends DeckColors {
  borderLight: string;
  /** The record-label surface under the platter, tinted with the deck colour. */
  deckLabel: string;
}

// ─── Turntable ───────────────────────────────────────────────────────────────

export type TurntableMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; width: number; height: number; colors: DeckColorsExt; deckId: 'A' | 'B' | 'C'; isPlaying: boolean; effectiveBPM: number }
  | { type: 'playback'; isPlaying: boolean; effectiveBPM: number }
  | { type: 'position'; posSec: number }
  /** The platter angle set from outside (Deck C's strokes, D1); null hands it back to the deck's own clock. */
  | { type: 'angle'; rad: number | null }
  | { type: 'velocity'; v: number }
  | { type: 'scratchActive'; active: boolean }
  | { type: 'resize'; w: number; h: number; dpr: number }
  | { type: 'colors'; colors: DeckColorsExt };

// ─── Track Overview ──────────────────────────────────────────────────────────

export interface OverviewScalars {
  playbackMode: string;
  songPos: number;
  totalPositions: number;
  cuePoint: number;
  loopActive: boolean;
  patternLoopStart: number;
  patternLoopEnd: number;
  /** Heard-position clock; the worker extrapolates it to each frame (positionAtFrame). */
  anchor: ClockAnchor;
  durationMs: number;
}

/** Scalars plus the analysis peaks; the peaks change only on track load / analysis. */
export interface OverviewState extends OverviewScalars {
  waveformPeaks: number[] | null;
  /** 3-band frequency peaks: [low[], mid[], high[]] — null until analysis completes */
  frequencyPeaks: number[][] | null;
}

export type OverviewMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; width: number; height: number; colors: DeckColors } & OverviewState
  | { type: 'state' } & OverviewState
  /** Position-rate update: scalars only, the worker keeps its stored peaks. */
  | { type: 'position' } & OverviewScalars
  | { type: 'resize'; w: number; h: number; dpr: number }
  | { type: 'colors'; colors: DeckColors };

// ─── Audio Waveform ──────────────────────────────────────────────────────────

export interface SerializedCuePoint {
  index: number;
  position: number;
  color: string;
  name: string;
}

/** Overview state embedded in the combined waveform display */
export interface WaveformOverviewState {
  frequencyPeaks: number[][] | null;
  loopActive: boolean;
  patternLoopStart: number;
  patternLoopEnd: number;
  cuePoint: number;
  totalPositions: number;
  colors: DeckColors;
  /** Beat positions in seconds (from analysis) for waveform grid overlay */
  beats: number[] | null;
  /** Downbeat (bar start) positions in seconds */
  downbeats: number[] | null;
}

export type WaveformMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; width: number; height: number; waveformPeaks: number[] | null; durationMs: number; anchor: ClockAnchor; cuePoints: SerializedCuePoint[]; overview: WaveformOverviewState }
  | { type: 'waveformPeaks'; peaks: number[] | null; durationMs: number }
  | { type: 'position'; anchor: ClockAnchor }
  | { type: 'cuePoints'; cuePoints: SerializedCuePoint[] }
  | { type: 'overview'; overview: WaveformOverviewState }
  | { type: 'otherDeck'; peaks: number[] | null; durationMs: number; anchor: ClockAnchor }
  | { type: 'resize'; w: number; h: number; dpr: number }
  | { type: 'stemPeaks'; stems: Record<string, number[]> | null };

// ─── Beat Grid ───────────────────────────────────────────────────────────────

export interface BeatMarker {
  position: number;
  beatsUntilNextMarker: number;
}

/** Analysis-derived beat grid (from essentia.js) */
export interface AnalysisBeatGrid {
  beats: number[];      // Beat positions in seconds
  downbeats: number[];  // Downbeat/bar-start positions in seconds
  bpm: number;
  timeSignature: number;
}

export type BeatGridMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; width: number; height: number; beatGrid: BeatMarker[]; analysisBeatGrid: AnalysisBeatGrid | null; durationMs: number; anchor: ClockAnchor; positionFraction: number }
  | { type: 'beatGrid'; beatGrid: BeatMarker[]; analysisBeatGrid: AnalysisBeatGrid | null; durationMs: number }
  | { type: 'position'; anchor: ClockAnchor; positionFraction: number }
  | { type: 'resize'; w: number; h: number; dpr: number };

// ─── Piano Keyboard ──────────────────────────────────────────────────────────

export interface KeyboardColors {
  bg: string;
  whiteKey: string;
  blackKey: string;
  whiteKeyDimmed: string;
  blackKeyDimmed: string;
  activeKey: string;
  divider: string;
  dividerLight: string;
  labelDark: string;
  labelLight: string;
  // Per-chromatic-note colors (0=C..11=B). When present, overrides whiteKey/blackKey.
  noteColors?: string[];
}

export interface KeyboardState {
  verticalZoom: number;
  scrollY: number;
  containerHeight: number;
  activeNotes: number[];
  scaleNotes: number[] | null;
  dragTargetMidi: number | null;
}

export type KeyboardMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; state: KeyboardState }
  | { type: 'state'; state: KeyboardState }
  | { type: 'hover'; midi: number | null }
  | { type: 'resize'; h: number; dpr: number }
  | { type: 'colors'; colors: KeyboardColors };

// ─── Velocity Lane ───────────────────────────────────────────────────────────

export interface SerializedNote {
  id: string;
  startRow: number;
  endRow: number;
  velocity: number;
  instrument: number | null;
}

export interface VelocityState {
  notes: SerializedNote[];
  horizontalZoom: number;
  scrollX: number;
  selectedNotes: string[];
  containerWidth: number;
}

export type VelocityMsg =
  | { type: 'init'; canvas: OffscreenCanvas; dpr: number; state: VelocityState }
  | { type: 'state'; state: VelocityState }
  | { type: 'hover'; noteId: string | null }
  | { type: 'resize'; w: number; dpr: number };

/** Everything a renderer's `render` needs for one frame. */
export interface TrackerRenderInput {
  patterns: PatternSnapshot[];
  currentPatternIndex: number;
  scrollX: number;
  cursor: CursorSnapshot;
  selection: SelectionSnapshot | null;
  playback: { row: number; smoothOffset: number; patternIndex: number; isPlaying: boolean; songPosition?: number; channelRows?: number[] };
  theme: ThemeSnapshot;
  ui: UIStateSnapshot;
  layout: ChannelLayoutSnapshot;
  dragOver: { channelIndex: number; rowIndex: number } | null;
  preview?: PatternPreviewSnapshot | null;
  lanes?: TrackerLanesSnapshot | null;
  /** 0..1 opacity of the drawn frame over the background; omitted = 1. */
  fade?: number;
}
