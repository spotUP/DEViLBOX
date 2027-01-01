/**
 * PatternEditorCanvas - Canvas-based pattern editor for maximum performance
 * Inspired by Bassoon Tracker's approach: canvas rendering with aggressive caching
 *
 * Hybrid approach: Canvas for pattern grid + HTML overlays for UI controls
 */

import { SONG_LANE_PATTERN_ID } from '@/types/automation';
import { mixBlockWidth, mixColumnWidth, shownMixColumns, type MixColumn } from '@/lib/tracker/mixColumns';
import { Button } from '@components/ui/Button';
import React, { useRef, useEffect, useLayoutEffect, useCallback, useState, useMemo } from 'react';
import { patternEdgeFadeStyle } from './patternEdgeFade';
import { edgeFade } from '@stores/themeMode';
import { useTrackerStore, useCursorStore, useTransportStore, useThemeStore, useEditorStore } from '@stores';
import { formatThemeActive } from '@stores/useThemeStore';
import { gridRowUnits } from '@stores/formatTheme';
import { gridThemeSnapshot, useInstrumentColorsKey, useInstrumentColorTable } from '@hooks/useInstrumentCategoryColor';
import { useChannelColorOf } from '@/hooks/useChannelColorOf';
import { useSongLoadStore } from '@stores/useSongLoadStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useVoicePreviewStore } from '@stores/useVoicePreviewStore';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import { useFormatStore } from '@stores/useFormatStore';
import { tfmxDescribeCell } from '@components/tfmx/tfmxAdapter';
import { channelLayout, notifyChannelLayout, fitAndStretchChannelWidths, channelAreaWidth, CHANNEL_PAD, MIN_FIT_CHANNEL_PAD, MIN_FIT_SCALE, ADD_CHANNEL_BUTTON_PX, subscribeChannelLayout, publishSharedScrollLeft, publishChannelLayout, type ChannelLayout } from './channelLayout';
import { ZOOM_MAX_PERCENT } from '@/lib/tracker/patternZoom';
import { wasmChannelRows, wasmGridPosition } from './wasmGridPosition';
import { computeChannelFollowScroll, createChannelFollowGate } from '@/lib/tracker/followScroll';
import { resolveCellColumn } from '@/lib/tracker/cellHitTest';
import { columnChars, noteColGroupWidth } from '@/lib/tracker/caretGeometry';
import { effectiveColumnVisibility, channelColumns } from '@stores/useCursorStore';
import { movePaneToRow, paneView, playheadInPane, usePaneView, useSplitPatternStore, type PaneIndex } from '@stores/useSplitPatternStore';
import { useEffectCellHover } from './useEffectCellHover';
import { sunVoxDescribeCell } from '@/lib/song/sunvoxEffectDescription';
import { sunVoxPatternEdges, sunVoxRowNumbers } from '@/lib/song/sunvoxTimeline';
import { proTracker4DescribeCell, proTracker4SubEffects } from '@/lib/song/protracker4EffectDescription';
import { effectCellWidth, gridEffectColumns } from '@/lib/tracker/effectNotation';
import { namedEffectTexts, namedEffectDescription, namedKnobReading } from '@/lib/tracker/namedEffectColumn';
import { HYBRID_LANE } from '@/lib/automation/hybridKnobLane';
import { openNamedEffectPicker } from './namedEffectPickerStore';
import { resolveScrollRow, resolveFormatViewRow } from '@/lib/tracker/playbackNavigation';
import { recordModeBorderClass } from '@/lib/tracker/patternEditorChrome';
import { SIDEWAYS_EDIT_CHANNELS, channelsInSightScale, isChannelVisible, keepChannelInSight, phoneChannelScroll } from '@/lib/tracker/visibleChannels';
import { useVisibleChannelMask } from '@/hooks/tracker/useVisibleChannelMask';
import { useSongCapabilities, activeSongCapabilities } from '@/hooks/useSongCapabilities';
import { formatEffectColumns } from '@/lib/formats/songCapabilities';
import { KnobBarNames, LaneEditLayer, LaneHoverTag, openLaneBox } from './LaneEditLayer';
import { KNOB_BAR_GAP, LANE_OPEN_W, LANE_STRIPE_W, stripedChannel } from '@engine/renderer/laneRects';
import { stripeCounts, stripeParameters } from '@/lib/automation/laneBars';
import { ChannelFocusLanes, writeFocusRows } from './ChannelFocusLanes';
import { GlobalLaneHeader } from './GlobalLaneHeader';
import { AutomationParameterPicker } from '../automation/AutomationParameterPicker';
import { MacroLanes } from './MacroLanes';
import { useUIStore } from '@stores/useUIStore';
import { useAutomationStore } from '@stores/useAutomationStore';
import { editRowBand, editRowTop, editRowWindow, freeCursorAnchor } from '@/lib/tracker/editRowAnchor';
import { usePatternEditor } from '@hooks/views/usePatternEditor';
import { COLLAPSED_CHANNEL_PAD } from '@hooks/views/automationLaneReserve';
import { buildLanesSnapshot } from '@/lib/automation/laneSnapshot';
import { ChannelVUMeter } from './ChannelVUMeter';
import { ChannelVUMeters } from './ChannelVUMeters';
import { ChannelColorPicker } from './ChannelColorPicker';
import { ChannelHeaderContextMenu } from './ChannelHeaderContextMenu';
import { ChannelHeaderButtons } from './ChannelHeaderButtons';
import { HEADER_LABEL_MIN_PX, FORMAT_HEADER_LABEL_MIN_PX, channelFxChipRoom, channelHeaderMinPx, COLLAPSED_CHANNEL_HEADER_MIN_PX } from './channelHeaderFit';
import { ChannelFxChip } from './ChannelFxChip';
import type { ChannelMenuHandlers } from './useChannelMenuItems';
import { CellContextMenu, useCellContextMenu } from './CellContextMenu';
import { ParameterEditor } from './ParameterEditor';
import { GENERATORS, type GeneratorType } from '@utils/patternGenerators';
import { Plus, Volume2, VolumeX, Headphones, ChevronLeft, ChevronRight } from 'lucide-react';
import { useMobilePatternGestures } from '@/hooks/useMobilePatternGestures';
import { useResponsiveSafe } from '@contexts/ResponsiveContext';
import { haptics } from '@/utils/haptics';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { getTrackerScratchController } from '@engine/TrackerScratchController';
import { followScratchGrab } from './scratchGrab';
import { getFormatPlaybackState, getClockPosition } from '@engine/FormatPlaybackState';
import { rowAtUnits, rowTop, textLaneLeft, textLanesWidth } from '@/lib/tracker/rowHeights';
import { foldsEffectColumns, shownEffectColumns, shownLaneEffectColumns, widestOpenWidths } from '@/lib/tracker/shownEffectColumns';
import { EFFECT_COLUMNS_TWEEN_MS } from '@engine/renderer/layoutTween';
import { createChannelRowsClock, createRowProgressClock, rowAhead } from '@engine/rowProgressClock';
import * as Tone from 'tone';
import { displayRingTime } from '@engine/audioLatency';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useDubStore } from '@stores/useDubStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { transposeCellPatch } from '@stores/tracker/tingTranspose';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { partColorAt, songPartTints } from '@lib/dub/partTints';
import { subscribeDubRouter } from '@/engine/dub/DubRouter';
import { getEffectiveSmoothScrolling } from '@stores/effectiveSmoothScrolling';
import type { CursorPosition } from '@typedefs';
// OffscreenCanvas + WebGL2 worker bridge
import { TrackerOffscreenBridge, swapWorkerCanvas } from '@engine/renderer/OffscreenBridge';
import { canDrawGridInWorker } from '@engine/renderer/offscreenCanvasSupport';
import { feedWorkerFromTracker } from './trackerWorkerFeed';
import { reportSynthError } from '@stores/useSynthErrorStore';
import { nextWorkerStartState, GL_INIT_GRACE_MS, type WorkerStartEvent, type WorkerStartState } from './trackerWatchdog';
import type {
  PatternSnapshot,
  ThemeSnapshot,
  UIStateSnapshot,
  ChannelLayoutSnapshot,
  ChannelSnapshot,
  CellSnapshot,
  LayoutMsg,
  TrackerLanesSnapshot,
  TrackerRenderInput,
} from '@engine/renderer/worker-types';
import TrackerWorkerFactory from '@/workers/tracker-render.worker.ts?worker';
import type { ColumnDef, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';
import { attachFormatKeyboard, formatKeyOwnedBy, POSITION_MATRIX_ATTR, type FormatKeyHost, type FormatCursor } from './formatKeyboard';
import { formatChannelLayout, formatColumnLefts, formatMeterCenter, formatColumnLabelsRepeatHeader, formatGutterWidth, FORMAT_CHAR_WIDTH, FORMAT_GUTTER_WIDTH, FORMAT_COLUMN_GAP, FORMAT_CHANNEL_PAD } from './formatChannelLayout';
import { toColumnSpec, formatPatternSnapshots, pasteFormatRows, type FormatGhostChannels } from '@/components/shared/format-editor-types';
import { transposeFormatNote } from './formatTranspose';
import { TrackerCanvas2DRenderer } from '@engine/renderer/TrackerCanvas2DRenderer';
import { TrackerVisualBackground } from './TrackerVisualBackground';
import { DUB_ROLE_OPTIONS, channelRoleLabel } from '@components/dub/channelRoleLabels';
import { useSongAutoRoles } from '@/hooks/dub/useSongAutoRoles';
import { setChannelRole } from '@/lib/dub/channelRole';
import { hasTd3FlagColumns, td3FlagBlockWidth, td3FlagColumnAt } from '@engine/td3Step';
import { expectRevealPart, reportRevealPart } from '@lib/startup/revealGate';

/** Header of a collapsed channel: number plus mute, solo and expand. One copy for the pattern and format headers. */
/** The source pattern under the cursor in one channel, as the original editor's header words it (Sonic Arranger "CP:0042"). */
const SourcePatternLabel: React.FC<{ pane?: PaneIndex; channel: number; prefix: string; digits: number }> = ({ pane, channel, prefix, digits }) => {
  const row = usePaneView(pane, (v) => v.cursor.rowIndex);
  const patternIndex = usePaneView(pane, (v) => v.patternIndex);
  const source = useTrackerStore((s) => s.patterns[patternIndex]?.channels[channel]?.rows[row]?.sourcePattern);
  if (source === undefined) return null;
  return <span className="font-mono text-[10px] text-text-muted flex-shrink-0">{prefix}{String(source).padStart(digits, '0')}</span>;
};

/**
 * The only channel colour in a header: one short bar at its left edge, the same size on every channel, plus the
 * active channel's underline in the theme accent. Own elements, not inline box-shadows or a tinted background:
 * those replaced the look's own header frame on some channels and left others plain (owner 2026-12-26).
 */
const ChannelHeaderMarks: React.FC<{ color?: string; active: boolean }> = ({ color, active }) => (
  <>
    <span data-channel-mark className="absolute left-px top-1 bottom-1 w-0.5 pointer-events-none" style={{ backgroundColor: color ?? 'var(--color-border-light)' }} />
    {active && <span className="absolute left-0 right-0 bottom-0 h-0.5 bg-accent-primary pointer-events-none" />}
  </>
);

const CollapsedChannelHeader: React.FC<{
  index: number;
  muted: boolean;
  solo: boolean;
  onMute: () => void;
  onSolo: () => void;
  onExpand: () => void;
}> = ({ index, muted, solo, onMute, onSolo, onExpand }) => (
  <div className="flex items-center justify-between w-full gap-0.5">
    <span className="font-mono text-[9px] flex-shrink-0 text-text-secondary">
      {(index + 1).toString().padStart(2, '0')}
    </span>
    <div className="flex items-center gap-0.5 flex-shrink-0">
      <button data-ui="button"
        onClick={onMute}
        className={`p-0.5 rounded transition-colors ${muted ? 'bg-accent-error/20 text-accent-error' : 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover'}`}
        title={muted ? 'Unmute' : 'Mute'}
      >
        {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
      </button>
      <button data-ui="button"
        onClick={onSolo}
        className={`p-0.5 rounded transition-colors ${solo ? 'bg-accent-primary/20 text-accent-primary' : 'text-text-muted hover:text-text-primary hover:bg-dark-bgHover'}`}
        title={solo ? 'Unsolo' : 'Solo'}
      >
        <Headphones size={12} />
      </button>
      <button data-ui="button"
        onClick={onExpand}
        className="p-0.5 rounded transition-colors text-text-muted hover:text-text-primary hover:bg-dark-bgHover"
        title="Expand Channel"
      >
        <ChevronRight size={12} />
      </button>
    </div>
  </div>
);

const CHAR_WIDTH = FORMAT_CHAR_WIDTH;

/** Width of the GLOBAL FX lane column rendered to the left of channel 1.
 *  Reserved when automation lanes are visible; pushes channels right by
 *  this much. Its lanes are drawn on this width by the grid renderer. */
const GLOBAL_LANE_W = 56;
// Mobile-scaled layout constants (must match TrackerCanvas2DRenderer MOBILE_SCALE)
const MOBILE_SCALE = 1.6;

/** TFMX, SunVox and ProTracker 4 grid cells use their own command names on hover; other formats use the XM/FT2 table. */
const songHoverDescriber = () => {
  const { tfmxNative, sunvoxFileData, uadePatternLayout } = useFormatStore.getState();
  return tfmxNative ? tfmxDescribeCell : sunvoxFileData ? sunVoxDescribeCell : proTracker4SubEffects(uadePatternLayout) ? proTracker4DescribeCell : null;
};
const M_CHAR_WIDTH = Math.round(CHAR_WIDTH * MOBILE_SCALE);
const M_LINE_NUMBER_WIDTH = Math.round(FORMAT_GUTTER_WIDTH * MOBILE_SCALE);
// Channel width is computed dynamically in render() based on acid/prob columns

// NOTE_NAMES, noteToString and hexByte moved to TrackerGLRenderer (WebGL worker)

interface ChannelTrigger {
  level: number;
  triggered: boolean;
}

interface PatternEditorCanvasProps {
  onAcidGenerator?: (channelIndex: number) => void;
  onRandomize?: (channelIndex: number) => void;
  visibleChannels?: number; // For mobile: how many channels to show
  startChannel?: number; // For mobile portrait: which channel to start from
  onSwipeLeft?: () => void; // For mobile: move cursor left
  onSwipeRight?: () => void; // For mobile: move cursor right
  onSwipeUp?: () => void; // For mobile: move cursor up
  onSwipeDown?: () => void; // For mobile: move cursor down
  // ── Format mode ──────────────────────────────────────────────────────────
  formatColumns?: ColumnDef[];
  formatChannels?: FormatChannel[];
  /** Previous/next song position (adjacentFormatPositions), drawn as read-only ghost rows when the ghost setting is on. */
  formatGhostChannels?: FormatGhostChannels;
  formatCurrentRow?: number;
  formatIsPlaying?: boolean;
  /** The format rows are SONG POSITIONS (an order/position matrix): while playing, the view rides
   *  formatCurrentRow (the playing position) one step per pattern, never the pattern-row clock or the
   *  shared cursor (which follow-playback moves every row). See resolveFormatViewRow. */
  formatRowsArePositions?: boolean;
  /** A separate editor beside the pattern editor (an instrument step table): its own cursor, keys only while focus
   *  is inside it, no focus on mount. A position matrix (formatRowsArePositions) is always one. */
  formatSeparateEditor?: boolean;
  onFormatCellChange?: OnCellChange;
  /** Called when the format cursor moves (row/channel/column). Lets parent sync external state. */
  /** The editor's own keys, checked before the shared format keys; return true when handled. */
  onFormatKey?: (e: KeyboardEvent, cursor: FormatCursor, dryRun?: boolean) => boolean;
  onFormatCursorChange?: (cursor: { channelIndex: number; rowIndex: number; columnIndex: number }) => void;
  /** Called with the row the user pressed on in THIS canvas. Unlike onFormatCursorChange (the cursor is shared by every
   *  format canvas on screen) it never fires for a move made in another canvas. A position matrix uses it to seek. */
  onFormatRowClick?: (row: number, channel: number) => void;
  /** A phone held sideways: a row of channel names over the columns in place of the one-channel header, and the grid
   *  scaled so that this many channels are in sight. */
  channelsInSight?: number;
  /** A phone held upright: the channel of the cursor, Mute and Solo are in the bar above the grid (UprightTrackerBar),
   *  so the grid draws no header of its own. A format with its own columns keeps it. */
  channelInBar?: boolean;
  /** Hide VU meters (for sub-editors like perf list that aren't main song views) */
  hideVUMeters?: boolean;
  /** Size the grid to this many rows below its own header and scroll strip, at its own row height; the parent's
   *  max height still caps it (the grid scrolls past that). Leave out to fill the parent. */
  fitRows?: number;
  /** Hide automation lanes overlay (for order matrices that reuse PatternEditorCanvas) */
  hideAutomationLanes?: boolean;
  /** Channel index offset for automation lanes in per-channel format mode.
   *  When MusicLine renders each channel as a separate instance, this tells
   *  the automation system which real channel this instance represents. */
  formatChannelOffset?: number;
  /** Sub-editor (a song order matrix) whose columns line up with the main pattern editor's channels: same offsets,
   *  widths, scale and horizontal scroll, while both have the same channel count. */
  alignToMainLayout?: boolean;
  /** Two patterns side by side: which pane this grid is. Undefined is the one editor (useSplitPatternStore). */
  pane?: PaneIndex;
}

/** Rows of a pattern of the song, for the row clock (it never runs past the last row). */
const patternRows = (pattern: number): number | undefined => useTrackerStore.getState().patterns[pattern]?.length;

// PERFORMANCE: Memoize to prevent re-renders on every scroll step
export const PatternEditorCanvas: React.FC<PatternEditorCanvasProps> = React.memo(({
  onAcidGenerator,
  onRandomize,
  visibleChannels: _visibleChannels, // Handled internally: canvas clips channels outside viewport
  startChannel: _startChannel = 0,   // Handled internally: canvas scrolls to cursor channel on mobile
  onSwipeLeft: _onSwipeLeft,   // Reserved - using internal handler instead
  onSwipeRight: _onSwipeRight, // Reserved - using internal handler instead
  onSwipeUp: _onSwipeUp,   // Reserved - currently allows native scroll
  onSwipeDown: _onSwipeDown, // Reserved - currently allows native scroll
  formatColumns,
  formatChannels,
  formatGhostChannels,
  formatCurrentRow,
  formatIsPlaying,
  formatRowsArePositions = false,
  formatSeparateEditor = false,
  onFormatCellChange,
  onFormatCursorChange,
  onFormatKey,
  onFormatRowClick,
  hideVUMeters = false,
  channelsInSight,
  channelInBar,
  fitRows,
  hideAutomationLanes: hideAutoLanesProp = false,
  formatChannelOffset = 0,
  alignToMainLayout = false,
  pane,
}) => {
  // Only the active pane is the main editor to the rest of the app: it alone publishes its layout and scale.
  const paneActive = useSplitPatternStore((s) => pane === undefined || s.active === pane);
  // The column layout the track scopes align to comes from the main editor
  // only; a sub-editor (the GoatTracker order matrix, a perf list) keeps its
  // own, or the scopes would line up with whichever canvas scrolled last.
  const ownLayoutRef = useRef<ChannelLayout>({ offsets: [], widths: [], scrollLeft: 0, numChannels: 0 });
  const layoutOut = hideVUMeters || !paneActive ? ownLayoutRef.current : channelLayout;
  // A phone held sideways is wider than the narrow breakpoint but is still a phone: it gets the
  // same one-channel touch header and touch handling, not the desktop header at 20 px.
  const { isMobile: isNarrow, isCoarsePointer } = useResponsiveSafe();
  // A finger gets the touch grid (tap, swipe, one 44 px channel header): phones both ways, and tablets.
  const isMobile = isNarrow || isCoarsePointer;

  const isFormatMode = !!formatColumns;
  const hasFormatGhosts = !!formatGhostChannels;

  // Refs for format mode values consumed by the RAF loop (must not cause re-subscribes)
  const isFormatModeRef     = useRef(isFormatMode);
  /** Wakes the worker-feed loop when it sleeps (stopped, nothing moving). */
  const wakeEditorLoopRef   = useRef<(() => void) | null>(null);
  /**
   * The pattern the WASM position last resolved to.
   *
   * While a WASM engine drives the display, the ROW and the PATTERN must come
   * from the SAME clock. They did not: the row was taken from `wasmPos.row`
   * unconditionally, while the pattern was only taken from `wasmPos.songPos`
   * when that passed a bounds check — and on the frames where it did not, the
   * pattern silently fell back to the tracker store's index while the row kept
   * following the engine. Sonix alternated between two different patterns
   * frame to frame; measured 2026-09-24 with `currentGlobalRow` frozen at 1408
   * and `currentPattern` pinned at 0 while `currentRow` advanced normally.
   */
  const wasmPatternRef      = useRef<number | null>(null);
  // A WASM engine reports whole rows; this measures their length for Smooth Scrolling.
  const wasmRowClockRef     = useRef(createRowProgressClock());
  const hostRowClockRef     = useRef(createRowProgressClock());
  const wasmChannelRowsClockRef = useRef(createChannelRowsClock());
  const formatCurrentRowRef = useRef(formatCurrentRow ?? 0);
  const formatIsPlayingRef  = useRef(formatIsPlaying ?? false);
  const formatRowsArePositionsRef = useRef(formatRowsArePositions);
  const separateEditor = formatRowsArePositions || formatSeparateEditor;
  const separateEditorRef = useRef(separateEditor);
  // Tracks last formatChannels identity sent to worker — RAF compares this to detect changes.
  const formatChannelsSentRef = useRef<FormatChannel[] | undefined>(undefined);
  // Pre-computed format pattern snapshot — updated every render so RAF always has fresh data
  // (avoids stale closure problem: the RAF effect only re-runs on dimensions.height change)
  const formatChannelsRef     = useRef<FormatChannel[] | undefined>(undefined);
  const formatPatternSnapshotRef = useRef<PatternSnapshot[]>([]);

  // Auto-focus in format mode so keyboard navigation works immediately
  // preventScroll: true — never let the browser auto-scroll a parent container
  // when we focus, otherwise the pattern editor jumps when the menu opens.
  useEffect(() => {
    // a position matrix never takes focus on mount: the pattern editor beside it owns the keys until the matrix is clicked
    if (isFormatMode && !separateEditor) containerRef.current?.focus({ preventScroll: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormatMode]);

  // Keep refs in sync with props on every render
  isFormatModeRef.current     = isFormatMode;
  formatCurrentRowRef.current = formatCurrentRow ?? 0;
  formatIsPlayingRef.current  = formatIsPlaying ?? false;
  formatRowsArePositionsRef.current = formatRowsArePositions;
  separateEditorRef.current = separateEditor;
  formatChannelsRef.current   = formatChannels;
  const onFormatCellChangeRef = useRef(onFormatCellChange);
  onFormatCellChangeRef.current = onFormatCellChange;
  if (isFormatMode && formatColumns && formatChannels) {
    formatPatternSnapshotRef.current = formatPatternSnapshots(formatChannels, formatColumns, formatGhostChannels);
  }
  // Mutable ref — set imperatively in useEffect to avoid StrictMode double-transferControlToOffscreen
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const headerScrollRef = useRef<HTMLDivElement>(null);
  const bottomScrollRef = useRef<HTMLDivElement>(null);
  // Throw flash: an Auto Dub move aimed at a lane flashes that lane's header in the
  // part colour it reads there. Web Animations on the header element: no React render.
  useEffect(() => subscribeDubRouter((ev) => {
    if (ev.origin !== 'ai' || ev.channelId === undefined) return;
    const el = headerScrollRef.current?.querySelector<HTMLElement>(`[data-channel-header="${ev.channelId}"]`);
    if (!el) return;
    const tracker = useTrackerStore.getState();
    const tints = songPartTints(tracker.patterns, tracker.patternOrder ?? [], useInstrumentStore.getState().instruments);
    const color = partColorAt(tints[paneView(pane).patternIndex], ev.channelId, ev.row);
    if (color) el.animate([{ backgroundColor: color }, {}], { duration: 400, easing: 'ease-out' });
  }), [pane]);
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  // Store changes that reshape the grid (hex mode, zoom, column visibility,
  // ghost patterns, ...) re-render through this tick so the ONE posting effect
  // below sends them with the layout they belong to.
  const [layoutTick, setLayoutTick] = useState(0);
  const requestLayoutPost = useCallback(() => setLayoutTick(t => t + 1), []);
  const [scrollLeft, setScrollLeft] = useState(0);
  // PERF: Use refs for scroll/visible state to avoid React re-renders during playback.
  // The canvas render loop updates these every frame — React state would cause 60Hz re-renders.
  // Overlay elements (MacroLanes) are positioned via direct DOM manipulation.
  const scrollYRef = useRef(0);
  /**
   * Where the overlays' row 0 belongs, in container pixels.
   *
   * Separate from `scrollYRef` (which holds the CANVAS's baseY) because they
   * are different quantities: the canvas draws row r at `baseY + (r - vStart) * rh`,
   * while an overlay holds row r at its own internal `r * rh`, so its top must
   * be `overlayTop`. The two differ by `(currentRow - topLines) * rh`.
   *
   * X7, reported 2026-09-18 as "the dub lane does not follow scroll": the RAF
   * loop wrote `overlayTop` imperatively while React re-rendered the same
   * elements declaring `top: scrollYRef.current` — the wrong quantity, and one
   * the idle branch never updated at all. Whichever wrote last won. The dub
   * lane lost most often because `AutomationLane` subscribes to the whole
   * automation store, so it re-renders far more than its neighbours and kept
   * snapping back to a stale number. One property, two owners, two answers.
   */
  const overlayTopRef = useRef(0);
  const visibleStartRef = useRef(0);
  const macroOverlayRef = useRef<HTMLDivElement>(null);
  const automationOverlayRef = useRef<HTMLDivElement>(null);
  const focusLanesRef = useRef<HTMLDivElement>(null);
  const peerCursorDivRef = useRef<HTMLDivElement>(null);
  // Peer selection overlay (DOM overlay div — kept local)
  const peerSelectionDivRef = useRef<HTMLDivElement>(null);
  // Ref-tracked channel layout so the RAF loop always has current values
  const channelOffsetsRef = useRef<number[]>([]);
  const channelWidthsRef = useRef<number[]>([]);

  // Cell context menu
  const cellContextMenu = useCellContextMenu();

  // PERF: Use ref instead of state for channel triggers to avoid re-renders
  const channelTriggersRef = useRef<ChannelTrigger[]>([]);

  // Accumulator for horizontal scroll resistance
  const scrollAccumulatorRef = useRef(0);

  // Set to true if worker reports WebGL2 is unsupported (iOS Safari)
  const [webglUnsupported, setWebglUnsupported] = useState(false);
  // True while the pattern-grid worker loads; shows "starting" instead of a blank grid.
  const [workerStarting, setWorkerStarting] = useState(false);
  // Grid background of the frame the worker drew last; unset until the first frame.
  const [drawnGridBg, setDrawnGridBg] = useState<{ grid: string; chrome: string }>();
  // Main-thread Canvas2D renderer ref (iOS fallback)
  const mainThreadRendererRef = useRef<TrackerCanvas2DRenderer | null>(null);
  const mainThreadRafRef = useRef<number>(0);

  const activeChannelIndex = usePaneView(pane, (v) => v.cursor.channelIndex);
  // The format editors share the tracker's ONE cursor (useCursorStore: row, channel, formatColumnIndex), so the
  // window key handler, Tab, the click handler and this canvas move and draw the same position (P14f).
  // A position matrix (formatRowsArePositions) is a separate editor next to the pattern editor: its rows are song
  // positions, not pattern rows, so it keeps its own cursor. Sharing the tracker cursor made a click or scroll in the
  // pattern editor scroll the matrix, and a pattern row past the last position pinned the matrix row to the bottom.
  // An instrument step table (formatSeparateEditor) is separate the same way: sharing the cursor moved the pattern
  // editor's cursor, and its keys went to the pattern editor, so the table took no edits (FC, 2026-12-06).
  const sharesTrackerCursor = !separateEditor;
  const [ownCursor, setOwnCursor] = useState<FormatCursor>({ channelIndex: 0, rowIndex: 0, columnIndex: 0 });
  const storedCursorRow = useCursorStore((s) => (isFormatMode && sharesTrackerCursor ? s.cursor.rowIndex : 0));
  const storedCursorCol = useCursorStore((s) => (isFormatMode && sharesTrackerCursor ? (s.cursor.formatColumnIndex ?? 0) : 0));
  const cursorChannel = sharesTrackerCursor ? activeChannelIndex : ownCursor.channelIndex;
  const cursorRow = sharesTrackerCursor ? storedCursorRow : ownCursor.rowIndex;
  const cursorCol = sharesTrackerCursor ? storedCursorCol : ownCursor.columnIndex;
  const formatCursor = useMemo(() => {
    const chs = formatChannels ?? [];
    const channelIndex = Math.max(0, Math.min(chs.length - 1, cursorChannel));
    const ch = chs[channelIndex];
    return {
      channelIndex,
      rowIndex: Math.max(0, Math.min((ch?.patternLength ?? 1) - 1, cursorRow)),
      columnIndex: Math.max(0, Math.min((ch?.columns ?? formatColumns ?? []).length - 1, cursorCol)),
    };
  }, [formatChannels, formatColumns, cursorChannel, cursorRow, cursorCol]);
  const formatCursorRef = useRef(formatCursor);
  formatCursorRef.current = formatCursor;
  const setFormatCursor = useCallback((next: FormatCursor | ((p: FormatCursor) => FormatCursor)) => {
    const prev = formatCursorRef.current;
    const value = typeof next === 'function' ? next(prev) : next;
    formatCursorRef.current = value;
    if (separateEditorRef.current) setOwnCursor(value);
    else useCursorStore.getState().setFormatCursor(value);
  }, []);
  // Notify parent of cursor changes (so SF2/GT stores stay in sync)
  const onFormatCursorChangeRef = useRef(onFormatCursorChange);
  onFormatCursorChangeRef.current = onFormatCursorChange;
  const onFormatRowClickRef = useRef(onFormatRowClick);
  onFormatRowClickRef.current = onFormatRowClick;
  useEffect(() => {
    onFormatCursorChangeRef.current?.(formatCursor);
  }, [formatCursor]);
  // Hex-column typing: how many digits of the current cell are in (a two-digit column takes two keys)
  const formatHexTypedRef = useRef<{ ch: number; row: number; col: number; digits: number } | null>(null);
  // Worker cursor of the format grid: in a half-typed hex cell the caret sits on the digit typed next.
  const formatCursorSnapshot = (rowIndex = formatCursorRef.current.rowIndex) => {
    const c = formatCursorRef.current, t = formatHexTypedRef.current;
    const digitIndex = t && t.ch === c.channelIndex && t.row === c.rowIndex && t.col === c.columnIndex ? t.digits : 0;
    return { rowIndex, channelIndex: c.channelIndex, columnType: String(c.columnIndex), digitIndex, noteColumnIndex: 0 };
  };

  // Format mode selection: normalized range (startRow <= endRow, startCol <= endCol)
  const [formatSelection, setFormatSelection] = useState<{
    startRow: number; endRow: number;
    startCol: number; endCol: number;
    anchorRow: number; anchorCol: number;  // original anchor before normalization
  } | null>(null);

  const formatSelectionRef = useRef<typeof formatSelection>(null);
  formatSelectionRef.current = formatSelection;

  // Format mode clipboard: array of rows, each row is column-key → value
  const formatClipboardRef = useRef<Record<string, number>[]>([]);

  // RAF-based held-arrow scrolling for format mode (matches useNavigationInput behavior)
  const formatHeldArrowRef = useRef<{ dir: number } | null>(null);
  const formatArrowRafRef = useRef(0);

  // Bridge to the OffscreenCanvas worker
  const bridgeRef = useRef<TrackerOffscreenBridge | null>(null);
  /** The last `lanes` snapshot built: re-posted to a new worker, read by the main-thread renderer. */
  const lanesSnapshotRef = useRef<TrackerLanesSnapshot | null>(null);
  // Ref-tracked scroll for immediate worker updates (avoids React re-renders on scroll)
  const scrollLeftRef = useRef(0);
  // The worker was given new patterns and is waiting for their channel layout (layoutHold.ts).
  const layoutOwedRef = useRef(false);
  const postedLayoutFnRef = useRef<unknown>(null);

  // ── Shared pattern editor logic ────────────────────────────────────────────
  const {
    pattern,
    currentPatternIndex,
    addChannel,
    toggleChannelMute,
    toggleChannelSolo,
    toggleChannelCollapse: _toggleChannelCollapse,
    setChannelColor,
    updateChannelName,
    setCell,
    copyTrack,
    cutTrack,
    pasteTrack,
    columnVisibility,
    rowHeight: sharedRowHeight,
    rowHeightRef,
    cursorRef,
    selectionRef,
    peerCursorRef,
    peerSelectionRef,
    bdAnimations,
  } = usePatternEditor(pane);

  const moveCursorToChannelAndColumn = useCursorStore((s) => s.moveCursorToChannelAndColumn);
  // Subscribe to active channel index so headers re-render when cursor moves channels
  const mobileChannelIndex = cursorRef.current.channelIndex;
  /** Sideways: the name, mute, solo and colour of the cursor's channel, over the top of the grid. */
  const [channelTools, setChannelTools] = useState(false);
  const selectedInstrumentName = useInstrumentStore((s) => {
    const inst = s.instruments.find((i) => i.id === s.currentInstrumentId);
    return inst ? instrumentDisplayName(inst) : '';
  });


  const trackerVisualBg = useSettingsStore(s => s.trackerVisualBg);
  const storeGridBg = useThemeStore(s => s.getCurrentTheme().colors.trackerRowEven);
  const storeChromeBg = useThemeStore(s => s.getCurrentTheme().colors.bg);
  const fadeBg = webglUnsupported ? { grid: storeGridBg, chrome: storeChromeBg } : drawnGridBg;
  const edgeFadeStyle = patternEdgeFadeStyle(
    useSettingsStore(s => s.patternEdgeFade),
    useSettingsStore(s => s.patternEdgeFadeAmount),
    // The worker grid takes a new look one or more frames after the theme store does: the overlay follows the
    // drawn frame, so both change in the same frame. The main-thread fallback draws straight from the store.
    fadeBg && edgeFade(fadeBg.grid, fadeBg.chrome),
  );
  // FT2 frames the pattern view in red while record (edit) mode is active.
  const recordMode = useEditorStore(s => s.recordMode);
  const showChannelNames = useUIStore(s => s.showChannelNames);
  // The startup jingle's lips have no automation lanes: the width goes to larger text (owner 2026-10-18).
  const jingleActive = useUIStore(s => s.jingleActive);
  const showAutomationLanes = useUIStore(s => s.showAutomationLanes) && !jingleActive;
  const showMacroLanes = useUIStore(s => s.showMacroLanes);

  // Channel role: the mixer's pick, else the classifier's — the same pair the
  // Dub Deck dropdown reads (useSongAutoRoles + channelRoleLabel).
  const mixerChannels = useMixerStore(s => s.channels);
  // Channels with effects of their own, one character each: their headers hold a chip, and only a change here re-lays the grid.
  const channelsWithFx = useMixerStore(s => s.channels.map(c => (c.insertEffects.length > 0 ? '1' : '0')).join(''));
  const autoRoles = useSongAutoRoles();

  // Use larger sizes on mobile iOS (Canvas2D main-thread path) for finger-friendly targets
  const mobileCanvas = webglUnsupported && isMobile;
  const CW = mobileCanvas ? M_CHAR_WIDTH : CHAR_WIDTH;
  // The row-number gutter holds the digits the theme's row number format asks for (TFMX card: 4 hex digits).
  // SunVox songs count their rows along the whole song (sunVoxRowNumbers): a long one needs four places.
  const longRuler = useTrackerStore(s => s.patterns.some((p) => p.sunvoxStartLine !== undefined
    && (p.sunvoxStartLine <= -100 || p.sunvoxStartLine + p.length > 1000)));
  const LINE_NUMBER_WIDTH = useThemeStore(s => formatGutterWidth(longRuler ? 'hex4' : s.getCurrentTheme().layers?.rowNumber));
  const rowNumberDigits = useThemeStore(s => Number(s.getCurrentTheme().layers?.rowNumber?.slice(-1) ?? 2));
  const baseRowUnits = useThemeStore(s => gridRowUnits(s.getCurrentTheme().layers?.font) ?? 24);
  // Gutter header as the original editor words it ("Pos", "STEP").
  const formatUi = useSongCapabilities().ui;
  const rowLabel = formatUi?.rowLabel ?? 'ROW';
  const sourcePatternLabel = formatUi?.sourcePatternLabel;
  const perChannelRowNumbers = !!formatUi?.perChannelRowNumbers;
  const onOffChannelHeader = !!formatUi?.onOffChannelHeader;
  const LNW = mobileCanvas ? M_LINE_NUMBER_WIDTH : LINE_NUMBER_WIDTH;

  // The GLOBAL lane (channelIndex -1) sits between the row-number gutter (LNW) and channel 0.
  // Song-pattern only: a separate editor (instrument step table, order list) has no song rows to automate.
  const globalLaneAllowed = showAutomationLanes && !hideAutoLanesProp && !separateEditor;
  // Per-channel "+" automation picker in each channel header (same gate the lanes overlay uses).
  const channelAutomationPickers = showAutomationLanes && !hideAutoLanesProp && !hideVUMeters;
  // Shown only once the song uses it, decided song-wide so the grid does not shift between patterns.
  // Until then a "+" in the row-number corner cell adds the first global parameter.
  // Curves only (song data): picking a parameter creates its curve, and Remove Lane deletes it.
  // Channel focus: one channel at the left edge, its lanes over the rest of the editor (ChannelFocusLanes).
  // A view of the song only: the other channels get width 0 below, the song's channels are not touched.
  const focusAllowed = channelAutomationPickers && !isFormatMode && !mobileCanvas;
  const focusChannelStored = useAutomationStore(s => s.focusChannel);
  const focusCh = focusAllowed && paneActive && focusChannelStored !== null && !!pattern?.channels[focusChannelStored - formatChannelOffset]
    ? focusChannelStored - formatChannelOffset : null;
  const songHasGlobalLane = useAutomationStore(s => s.curves.some(c => c.channelIndex === -1 && c.patternId !== SONG_LANE_PATTERN_ID));
  const globalLaneVisible = globalLaneAllowed && songHasGlobalLane;
  // Head of the row-number column. The column is only as wide as the row numbers: the label and the "+" together
  // were wider, so the "+" lay over the first channel and the label was cut. One of the two, never both.
  const gutterHead = globalLaneAllowed && !globalLaneVisible
    ? <AutomationParameterPicker inline channelIndex={-1} patternId={pattern?.id} buttonTitle="Add global automation lane" />
    : rowLabel;

  // Channel Metrics: calculate numChannels, offsets, and widths once per pattern/theme change
  const fitChannels = useSettingsStore(s => s.fitAllChannelsTracker) && !mobileCanvas;
  // With fit off the pattern is drawn at the zoom slider's scale; `fitScale` below is the scale in use either way.
  const manualScale = useUIStore(s => s.trackerZoom) / 100;
  // The main editor's published layout (new arrays only when it changes; scroll is followed further down).
  const mainScale = useUIStore(s => s.trackerScale);
  const [mainLayout, setMainLayout] = useState<{ offsets: number[]; widths: number[] } | null>(null);
  useEffect(() => {
    if (!alignToMainLayout) return;
    const read = () => setMainLayout(prev =>
      prev && prev.offsets === channelLayout.offsets && prev.widths === channelLayout.widths
        ? prev : { offsets: channelLayout.offsets, widths: channelLayout.widths });
    read();
    return subscribeChannelLayout(read);
  }, [alignToMainLayout]);
  // The header's "+" column; the channel layout leaves room for it.
  const showAddChannel = !isFormatMode && !isMobile && (pattern?.channels.length ?? 0) < 16;
  const addChannelPx = showAddChannel ? ADD_CHANNEL_BUTTON_PX : 0;
  // Channels with no data in any pattern are width 0 (hidden, not deleted): one list for the grid, headers, scopes, meters and the fit scale.
  const visibleMask = useVisibleChannelMask();
  // Songs with many effect columns show all of them in the cursor's channel only (shownEffectColumns.ts).
  const [isDragging, setIsDragging] = useState(false);
  const effectColumnsAtCursorOnly = useSettingsStore(s => s.effectColumnsAtCursorOnly);
  const effectTotals = pattern?.channels.map(c => formatEffectColumns(gridEffectColumns(c.channelMeta), activeSongCapabilities().ui)) ?? [];
  // The sideways phone while it plays: many channels in sight, so every channel shows its first effect column only.
  const overview = !!channelsInSight && channelsInSight > SIDEWAYS_EDIT_CHANNELS;
  const foldEffects = !isFormatMode && !!pattern
    && (overview ? effectTotals.some((n) => n > 1) : effectColumnsAtCursorOnly && foldsEffectColumns(effectTotals));
  // The columns stay put while the pointer is down, so a press or a drag selects what is under it; they slide on release.
  const openChannelRef = useRef(activeChannelIndex);
  if (!isDragging) openChannelRef.current = activeChannelIndex;
  const openChannel = foldEffects && !overview ? openChannelRef.current : -1;
  // Automation lanes: a stripe of bars per lane at the right edge of its channel (laneRects.ts). Format
  // editors have their own channel numbering and get none.
  const lanesOn = showAutomationLanes && !hideAutoLanesProp && !isFormatMode;
  // Stripes per channel, song-wide: the same array until a lane is added or removed, so painting never rebuilds the layout.
  // Amiga Hybrid, bars first (owner 2026-12-29): the knob column is one bar column per knob of the track, with or without
  // the lanes switched on. Those lanes are a view of the cells (fromCells) and are then no stripes.
  const knobBarsOn = !useUIStore(s => s.showKnobCodes) && !jingleActive && !hideAutoLanesProp && !isFormatMode;
  const laneStripeCounts = useAutomationStore(s => stripeCounts(s.curves, knobBarsOn ? 'stored' : 'all'));
  const knobBarCounts = useAutomationStore(s => stripeCounts(s.curves, 'cells'));
  const stripesOf = useCallback((ch: number): number =>
    (lanesOn && pattern?.channels[ch] && stripedChannel(pattern.channels[ch]) ? laneStripeCounts[ch] ?? 0 : 0), [lanesOn, pattern, laneStripeCounts]);
  const knobBarsOf = useCallback((ch: number): number =>
    (knobBarsOn && pattern?.channels[ch] && stripedChannel(pattern.channels[ch]) ? knobBarCounts[ch] ?? 0 : 0), [knobBarsOn, pattern, knobBarCounts]);
  /** Width a channel keeps free of its centred text, at pattern scale 1: its stripes, and the bar columns of the knob column past the first (laneRects.ts laneStripeReserve). */
  const laneReserve = useCallback((ch: number, charWidth: number): number =>
    stripesOf(ch) * LANE_STRIPE_W + Math.max(0, knobBarsOf(ch) - 1) * effectCellWidth(charWidth, pattern?.channels[ch]?.channelMeta?.effectNotation), [stripesOf, knobBarsOf, pattern]);
  const { numChannels, channelOffsets: rawChannelOffsets, channelWidths, totalChannelsWidth, fitScale, drawnEffectCols } = useMemo((): {
    numChannels: number; channelOffsets: number[]; channelWidths: number[]; totalChannelsWidth: number; fitScale: number;
    /** Effect columns drawn per channel; absent when every channel draws all of its own. */
    drawnEffectCols?: number[];
  } => {
    // Global lane reserves GLOBAL_LANE_W between LNW (row number gutter) and
    // channel 0. When visible, every channel offset shifts right by that much.
    const globalLaneOffset = globalLaneVisible ? GLOBAL_LANE_W : 0;
    // FORMAT MODE: compute widths from column definitions (per-channel columns supported)
    if (isFormatMode && formatColumns && formatChannels) {
      const n = formatChannels.length;
      if (alignToMainLayout && mainLayout && n > 0 && mainLayout.widths.length === n && mainLayout.offsets.length === n) {
        const end = mainLayout.offsets[n - 1] + mainLayout.widths[n - 1];
        return {
          numChannels: n,
          channelOffsets: mainLayout.offsets,
          channelWidths: mainLayout.widths,
          totalChannelsWidth: end - Math.floor(LNW * mainScale),
          fitScale: mainScale,
        };
      }
      return formatChannelLayout({
        formatChannels,
        formatColumns,
        charWidth: CW,
        leftEdge: LNW + globalLaneOffset,
        columnGap: mobileCanvas ? Math.round(FORMAT_COLUMN_GAP * MOBILE_SCALE) : FORMAT_COLUMN_GAP,
        channelPad: mobileCanvas ? Math.round(FORMAT_CHANNEL_PAD * MOBILE_SCALE) : FORMAT_CHANNEL_PAD,
        availableWidth: dimensions.width,
        fit: fitChannels,
        manualScale: mobileCanvas ? 1 : manualScale,
        maxFitScale: mobileCanvas ? 1 : ZOOM_MAX_PERCENT / 100,
        gutter: LNW,
        // Label-only (synthetic) channels have no buttons to fit.
        headerMinPx: mobileCanvas ? [] : formatChannels.map((ch, i) => {
          const c = ch.isPatternChannel ? pattern?.channels[i] : undefined;
          return !c ? 0 : c.collapsed ? COLLAPSED_CHANNEL_HEADER_MIN_PX : channelHeaderMinPx(FORMAT_HEADER_LABEL_MIN_PX + channelFxChipRoom(channelsWithFx[i] === '1'));
        }),
      });
    }

    if (!pattern) return {
      numChannels: 0,
      channelOffsets: [],
      channelWidths: [],
      totalChannelsWidth: 0,
      fitScale: 1,
    };

    const nc = pattern.channels.length;
    const noteWidth = CW * 3 + 4;
    // Content is centred in the channel, so a number cell on both sides keeps the left-edge row number clear of it.
    // shortcut: the right-hand cell is empty space; shift the content instead if the card wants it tighter.
    const rowNumberRoom = perChannelRowNumbers ? 2 * (rowNumberDigits * CW + 6) : 0;

    // Determine extra column visibility from store settings (stable!)
    const showAcid = columnVisibility.flag1 || columnVisibility.flag2 || columnVisibility.flag3 || columnVisibility.flag4;
    const showProb = columnVisibility.probability;

    // Minimum width of a channel that draws `effectCols` effect columns
    const widthOf = (ch: number, effectCols: number): number => {
      const channel = pattern.channels[ch];
      const isCollapsed = channel?.collapsed;

      if (!isFormatMode && !isChannelVisible(visibleMask, ch)) {
        return 0;
      } else if (isCollapsed) {
        return noteWidth + (mobileCanvas ? 64 : COLLAPSED_CHANNEL_PAD);
      } else {
        const effectWidth = effectCols * effectCellWidth(CW, channel?.channelMeta?.effectNotation);
        const noteCols = channel?.channelMeta?.noteCols ?? 1;
        const extraNoteColWidth = (noteCols - 1) * (noteWidth + CW * 4 + 12);
        const paramWidth = CW * 4 + 8
          - (columnVisibility.volume ? 0 : noteCols * (CW * 2 + 4))
          + effectWidth
          + extraNoteColWidth
          + noteCols * CW * ((channel?.channelMeta?.instrumentDigits ?? 2) - 2)
          + (showAcid ? td3FlagBlockWidth(CW) : 0)
          + (showProb ? CW * 2 + 4 : 0)
          + (channel?.rows[0]?.ornament !== undefined ? CW + 4 : 0)
          + mixBlockWidth(CW, columnVisibility);
        // A channel with several text columns (ChannelData.textLanes, rowHeights.ts) holds them side by side, each as
        // wide as the effect columns it draws; the padding is the channel's, once.
        return textLanesWidth(channel?.textLanes ?? 1, shownLaneEffectColumns(channel?.laneEffectCols, effectCols), effectCols, noteWidth + paramWidth, effectCellWidth(CW, channel?.channelMeta?.effectNotation))
          + (mobileCanvas ? 96 : overview ? MIN_FIT_CHANNEL_PAD : CHANNEL_PAD) + rowNumberRoom
          // Room for the channel's stripes of bars. An open lane takes none: it lies over what is to its right.
          + laneReserve(ch, CW);
      }
    };
    const totals = pattern.channels.map(c => formatEffectColumns(gridEffectColumns(c.channelMeta), activeSongCapabilities().ui));
    const drawn = foldEffects ? shownEffectColumns(totals, openChannel) : undefined;
    const minWidths = (drawn ?? totals).map((cols, ch) => widthOf(ch, cols));
    const scaleWidths = foldEffects && !overview
      ? widestOpenWidths(shownEffectColumns(totals, -1).map((cols, ch) => widthOf(ch, cols)), totals.map((cols, ch) => widthOf(ch, cols)))
      : minWidths;

    // Few channels fill the canvas (scopes, headers, meters and hit-testing all
    // read these widths); many channels keep their minimums and scroll. The
    // mobile canvas scrolls channel by channel, so it keeps minimums.
    // Fit first (shrink the whole pattern so every channel is on screen), then stretch.
    // A phone held sideways: the first channels that should be in sight decide the scale.
    const sightScale = channelsInSight
      ? channelsInSightScale(minWidths, channelsInSight, dimensions.width, LNW + globalLaneOffset) : manualScale;
    const fitted = mobileCanvas
      ? { scale: 1, leftEdge: LNW + globalLaneOffset, widths: minWidths }
      : fitAndStretchChannelWidths(minWidths, LNW + globalLaneOffset, channelAreaWidth(dimensions.width, showAddChannel), fitChannels && !channelsInSight, sightScale, ZOOM_MAX_PERCENT / 100,
          channelsInSight ? [] : pattern.channels.map((c, i) => (c.collapsed ? COLLAPSED_CHANNEL_HEADER_MIN_PX : channelHeaderMinPx(HEADER_LABEL_MIN_PX + channelFxChipRoom(channelsWithFx[i] === '1')))),
          MIN_FIT_SCALE, CHANNEL_PAD - MIN_FIT_CHANNEL_PAD, scaleWidths);
    // Channel focus keeps the channel at its normal width and hides the others the way the visible mask does.
    const widths = focusCh === null ? fitted.widths : fitted.widths.map((w, i) => (i === focusCh ? w : 0));
    const offsets: number[] = [];
    let currentX = fitted.leftEdge;
    for (const w of widths) { offsets.push(currentX); currentX += w; }

    return {
      numChannels: nc,
      channelOffsets: offsets,
      channelWidths: widths,
      totalChannelsWidth: currentX - Math.floor(LNW * fitted.scale),
      fitScale: fitted.scale,
      drawnEffectCols: drawn,
    };
  }, [pattern, columnVisibility, isFormatMode, formatColumns, formatChannels, mobileCanvas, CW, LNW, perChannelRowNumbers, rowNumberDigits, globalLaneVisible, dimensions.width, fitChannels, manualScale, visibleMask, showAddChannel, alignToMainLayout, mainLayout, mainScale, foldEffects, openChannel, channelsWithFx, focusCh, stripesOf, channelsInSight, overview]);

  // Row-number gutter and global lane at the fitted scale (canvas px). Everything
  // the worker draws is scaled by fitScale, so these are what the DOM must match.
  const lnwPx = Math.floor(LINE_NUMBER_WIDTH * fitScale);
  const lnwCanvasPx = mobileCanvas ? LNW : lnwPx; // the gutter the canvas itself draws (mobile has its own)
  const globalLanePx = globalLaneVisible ? (mobileCanvas ? GLOBAL_LANE_W : Math.floor((LINE_NUMBER_WIDTH + GLOBAL_LANE_W) * fitScale) - lnwPx) : 0;
  // A pane fits its own pattern, so its rows follow its own scale; the published one is the active pane's.
  const rowHeight = pane === undefined ? sharedRowHeight : Math.round(baseRowUnits * fitScale);
  useEffect(() => { rowHeightRef.current = rowHeight; }, [rowHeight, sharedRowHeight, rowHeightRef]);
  const publishFitScale = useUIStore(s => s.setTrackerScale);
  // Publish on change, reset only on unmount: a cleanup that reset on every
  // change flapped the store (1.5 -> 1 -> 1.5) and cost two extra commits, each
  // posting the same layout again.
  const publishesScale = !hideVUMeters && paneActive;
  const publishesScaleRef = useRef(publishesScale);
  publishesScaleRef.current = publishesScale;
  useEffect(() => { if (publishesScale) publishFitScale(fitScale); }, [fitScale, publishFitScale, publishesScale]);
  useEffect(() => () => { if (publishesScaleRef.current) publishFitScale(1); }, [publishFitScale]);
  const fitScaleRef = useRef(fitScale);
  const dimensionsRef = useRef(dimensions);
  dimensionsRef.current = dimensions;
  // The grid's height with the dub deck closed: the deck takes its height from
  // the editor column, so grid + deck is what the grid had before it opened.
  // The edit row keeps its deck-closed position against it (see editRowTop).
  const dubDeckHeight = useUIStore(s => s.dubDeckHeight);
  // The deck takes its height from the pattern editor only; a position matrix keeps its height, so its edit row
  // centres in its own height (the deck offset pinned the matrix row to the bottom edge).
  const deckOffset = formatRowsArePositions ? 0 : dubDeckHeight;
  const referenceHeight = dimensions.height + deckOffset;
  const referenceHeightRef = useRef(referenceHeight);
  referenceHeightRef.current = referenceHeight;
  // First row shown while the cursor moves freely over the grid (centralise cursor off).
  const freeTopRowRef = useRef(0);
  /** The anchor `editRowTop` takes now: the grid's own, or the free cursor's when centralise cursor is off.
   *  A playing pattern scrolls under a fixed bar, and a format view keeps its centred row. */
  const gridReferenceHeight = useCallback((): number => {
    if (isFormatModeRef.current || useUIStore.getState().centraliseCursor) return referenceHeightRef.current;
    const playing = (useTransportStore.getState().isPlaying && playheadInPane(pane)) || useWasmPositionStore.getState().active;
    if (playing) return referenceHeightRef.current;
    const anchor = freeCursorAnchor(
      paneView(pane).cursor.rowIndex, freeTopRowRef.current, dimensionsRef.current.height, rowHeightRef.current);
    freeTopRowRef.current = anchor.topRow;
    return anchor.referenceHeight;
  }, [pane]);
  const lnwPxRef = useRef(lnwPx);
  fitScaleRef.current = fitScale;
  lnwPxRef.current = lnwPx;
  const globalLanePxRef = useRef(globalLanePx);
  globalLanePxRef.current = globalLanePx;

  // Center channels horizontally when in fullscreen and channels don't fill the viewport
  const editorFullscreen = useUIStore(s => s.editorFullscreen);
  const centerPadding = useMemo(() => {
    if (!editorFullscreen || numChannels === 0) return 0;
    const usedWidth = lnwCanvasPx + totalChannelsWidth + addChannelPx;
    if (usedWidth >= dimensions.width) return 0;
    return Math.floor((dimensions.width - usedWidth) / 2);
  }, [editorFullscreen, totalChannelsWidth, addChannelPx, dimensions.width, numChannels, lnwCanvasPx]);

  const channelOffsets = useMemo(
    () => (centerPadding === 0 ? rawChannelOffsets : rawChannelOffsets.map(x => x + centerPadding)),
    [rawChannelOffsets, centerPadding],
  );

  // Format meters sit in a glyph-free span of each channel so they never cover cell text.
  const meterCenters = useMemo(
    () => (isFormatMode && formatColumns && formatChannels
      ? formatChannels.map((ch, i) => formatMeterCenter(ch.columns ?? formatColumns, channelWidths[i] / fitScale, CHAR_WIDTH) * fitScale)
      : undefined),
    [isFormatMode, formatColumns, formatChannels, channelWidths, fitScale],
  );

  // Keep channelOffsetsRef/channelWidthsRef in sync for the RAF loop (selection math)
  // Also publish to shared channelLayout for TrackScopesStrip alignment
  useEffect(() => {
    channelOffsetsRef.current = channelOffsets;
    channelWidthsRef.current = channelWidths;
    if (pane !== undefined) layoutOut.scrollLeft = scrollLeftRef.current;
    publishChannelLayout(layoutOut, channelOffsets, channelWidths, numChannels);
  }, [channelOffsets, channelWidths, numChannels, layoutOut, pane]);

  // Calculate if all channels fit in viewport (for disabling horizontal scroll)
  const allChannelsFit = useMemo(() => {
    if (!pattern || numChannels === 0) return true;
    return (lnwCanvasPx + totalChannelsWidth + addChannelPx) <= dimensions.width;
  }, [totalChannelsWidth, addChannelPx, numChannels, dimensions.width, pattern, lnwCanvasPx]);

  // Mobile gesture handlers
  // Vertical swipes move the cursor up/down
  const handleSwipeUp = useCallback(() => {
    if (!pattern || !isMobile) return;
    const cursor = cursorRef.current;
    const newRow = Math.max(0, cursor.rowIndex - 4); // Move up 4 rows
    useCursorStore.getState().moveCursorToRow(newRow);
  }, [pattern, isMobile]);

  const handleSwipeDown = useCallback(() => {
    if (!pattern || !isMobile) return;
    const cursor = cursorRef.current;
    const newRow = Math.min(pattern.length - 1, cursor.rowIndex + 4); // Move down 4 rows
    useCursorStore.getState().moveCursorToRow(newRow);
  }, [pattern, isMobile]);

  // Continuous scroll handler for drag scrolling
  const handleScroll = useCallback((deltaY: number) => {
    if (!pattern || !isMobile) return;

    // Check if scratch should be active (same logic as wheel handler)
    const playing = useTransportStore.getState().isPlaying && playheadInPane(pane);
    const uiState = useUIStore.getState();
    const isDJView = uiState.activeView === 'dj';
    const scratchToggleOn = uiState.scratchEnabled;
    const shouldUseScratch = isDJView || scratchToggleOn || playing;

    if (shouldUseScratch) {
      const scratch = getTrackerScratchController();
      // Touch deltaY is in pixels; scale similarly to wheel (deltaMode 0 = pixel)
      scratch.onScrollDelta(deltaY, performance.now(), 0);
      return;
    }

    // Convert pixels to rows
    const rowDelta = Math.round(deltaY / rowHeightRef.current);

    if (Math.abs(rowDelta) > 0) {
      const cursor = cursorRef.current;
      const newRow = Math.max(0, Math.min(pattern.length + 31, cursor.rowIndex + rowDelta));
      useCursorStore.getState().moveCursorToRow(newRow);
    }
  }, [pattern, isMobile]);

  // Ref to accumulate horizontal scroll distance
  const horizontalAccumulatorRef = useRef(0);

  const handleHorizontalScroll = useCallback((deltaX: number) => {
    if (!pattern || !isMobile) return;

    // We use a sensitivity threshold for horizontal column movement
    // Roughly 20px per column step feels good
    const COLUMN_STEP_THRESHOLD = 25;
    horizontalAccumulatorRef.current += deltaX;

    if (Math.abs(horizontalAccumulatorRef.current) >= COLUMN_STEP_THRESHOLD) {
      const steps = Math.trunc(horizontalAccumulatorRef.current / COLUMN_STEP_THRESHOLD);
      horizontalAccumulatorRef.current -= steps * COLUMN_STEP_THRESHOLD;

      // Move cursor by N steps
      const cursorStore = useCursorStore.getState();
      for (let i = 0; i < Math.abs(steps); i++) {
        cursorStore.moveCursor(steps > 0 ? 'right' : 'left');
      }
    }
  }, [pattern, isMobile]);

  // Handle tap on pattern canvas - move cursor to tapped cell
  /** What a channel draws and how wide, at pattern scale 1: shared by the hit test and the place of the knob column. */
  const channelContent = useCallback((channelIndex: number) => {
    // Match the GL renderer's centering: content is centered within channel width
    const cell = pattern?.channels[channelIndex]?.rows[0];
    const channel = pattern?.channels[channelIndex];
    // Shown columns, as the renderer draws them: columns switched on over empty cells take their width too.
    const vis = effectiveColumnVisibility();
    const hasAcid = !!(vis.flag1 || vis.flag2 || vis.flag3 || vis.flag4);
    const hasProb = vis.probability;
    const hasOrn = cell?.ornament !== undefined;
    const channelEffectCols = drawnEffectCols?.[channelIndex] ?? formatEffectColumns(gridEffectColumns(channel?.channelMeta), activeSongCapabilities().ui);
    const laneEffectCols = shownLaneEffectColumns(channel?.laneEffectCols, channelEffectCols);
    const totalNoteCols = channel?.channelMeta?.noteCols ?? 1;
    // For multi-note cols: each group = note+inst+vol+gaps
    const hasVolume = vis.volume;
    const NOTE_COL_GROUP_W = noteColGroupWidth(CHAR_WIDTH, hasVolume, channel?.channelMeta?.instrumentDigits);
    const effectNotation = channel?.channelMeta?.effectNotation;
    const effCellW = effectCellWidth(CHAR_WIDTH, effectNotation);
    const fullContentWidth = NOTE_COL_GROUP_W * totalNoteCols + channelEffectCols * effCellW
      + (hasAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0) + (hasProb ? CHAR_WIDTH * 2 + 4 : 0)
      + (hasOrn ? CHAR_WIDTH + 4 : 0) + mixBlockWidth(CHAR_WIDTH, vis);
    return { channel, vis, hasAcid, hasProb, hasOrn, channelEffectCols, laneEffectCols, totalNoteCols, hasVolume, NOTE_COL_GROUP_W, effectNotation, effCellW, fullContentWidth };
  }, [pattern, drawnEffectCols]);
  /** Left edge of the knob column of a channel in screen pixels from the channel's left edge, as the renderer centres it. */
  const knobColumnLeft = useCallback((ch: number): number => {
    const g = channelContent(ch);
    const textWidth = (channelWidths[ch] ?? 0) / fitScale - laneReserve(ch, CHAR_WIDTH);
    return (Math.floor((textWidth - g.fullContentWidth) / 2) + g.totalNoteCols * g.NOTE_COL_GROUP_W) * fitScale;
  }, [channelContent, channelWidths, fitScale, laneReserve]);

  const getCellFromCoords = useCallback((clientX: number, clientY: number) => {
    if (!pattern || !containerRef.current) return null;

    const rect = containerRef.current.getBoundingClientRect();
    const relativeX = clientX - rect.left + scrollLeft;
    const relativeY = clientY - rect.top;

    // Adjust for scrollY (which is baseY in render)
    // We want to know which row is at relativeY. The currentRow is at centerLineTop.
    const centerLineTop = editRowTop(dimensions.height, rowHeightRef.current, gridReferenceHeight());
    const rowOffset = Math.floor((relativeY - centerLineTop) / rowHeightRef.current);
    
    const transportState = useTransportStore.getState();
    const cursor = cursorRef.current;
    const currentRow = resolveScrollRow(
      transportState.isPlaying && playheadInPane(pane),
      useEditorStore.getState().followPlayback,
      transportState.currentRow,
      cursor.rowIndex,
    );
    let rowIndex = currentRow + rowOffset;

    let channelIndex = 0;
    let foundChannel = false;

    for (let ch = 0; ch < numChannels; ch++) {
      const off = channelOffsets[ch];
      const w = channelWidths[ch];
      if (relativeX >= off && relativeX < off + w) {
        channelIndex = ch;
        foundChannel = true;
        break;
      }
    }

    if (!foundChannel) {
      if (relativeX < lnwCanvasPx) {
        channelIndex = 0;
      } else {
        return null;
      }
    }

    const { channel, vis, hasAcid, hasProb, hasOrn, channelEffectCols, laneEffectCols, totalNoteCols, hasVolume, NOTE_COL_GROUP_W, effectNotation, effCellW, fullContentWidth } = channelContent(channelIndex);

    // A column with rows of unequal height: the row drawn under the pointer (the inverse of the renderer's placement).
    // With several text columns (rowHeights.ts) the pointer's text column picks the row, and x counts from that column.
    const rowTops = channel?.rowTops;
    const textLanes = channel?.collapsed ? 1 : channel?.textLanes ?? 1;
    const channelX = relativeX - (channelOffsets[channelIndex] ?? 0);
    // The text is centred left of the channel's stripes of bars, as the renderer draws it.
    const laneLeft = (l: number) => textLaneLeft(l, textLanes, laneEffectCols, channelEffectCols, fullContentWidth, effCellW, (channelWidths[channelIndex] ?? 0) - laneReserve(channelIndex, CHAR_WIDTH) * fitScale);
    let lane = 0;
    while (lane < textLanes - 1 && channelX >= laneLeft(lane + 1)) lane++;
    if (rowTops) rowIndex = rowAtUnits(rowTops, rowTop(rowTops, currentRow) + (relativeY - centerLineTop) / rowHeightRef.current, channel?.rowLanes, lane);

    // Determine column type
    if (channel?.collapsed) return { rowIndex: Math.max(0, Math.min(rowIndex, pattern.length - 1)), channelIndex, columnType: 'note' };

    // The pointer's text column draws its own effect columns (ChannelData.laneEffectCols).
    const effectCols = textLanes > 1 ? laneEffectCols?.[lane] ?? channelEffectCols : channelEffectCols;
    const chContentWidth = fullContentWidth - (channelEffectCols - effectCols) * effCellW;
    // The renderer draws at fitScale, so cell geometry is measured in scale-1 px.
    const chW = (laneLeft(lane + 1) - laneLeft(lane)) / fitScale;
    const centeringOffset = Math.floor((chW - chContentWidth) / 2);
    let localX = Math.max(0, (channelX - laneLeft(lane)) / fitScale - centeringOffset);
    // The knob column as bar columns: every bar column is the knob column, and what lies right of them is that far right.
    const knobBars = knobBarsOf(channelIndex);
    const knobStart = totalNoteCols * NOTE_COL_GROUP_W;
    let knobBar: number | undefined;
    if (knobBars > 0 && localX >= knobStart) {
      if (localX < knobStart + knobBars * effCellW) { knobBar = Math.floor((localX - knobStart) / effCellW); localX -= knobBar * effCellW; }
      else localX -= (knobBars - 1) * effCellW;
    }

    // Pure decider resolves the exact column AND nibble (see cellHitTest.ts).
    const hit = resolveCellColumn({
      localX,
      charWidth: CHAR_WIDTH,
      totalNoteCols,
      effectCols,
      effectNotation,
      hasAcid,
      hasProb,
      hasOrn,
      hasVolume,
      instrumentDigits: channel?.channelMeta?.instrumentDigits,
      mixStart: chContentWidth - mixBlockWidth(CHAR_WIDTH, vis),
      mixColumns: shownMixColumns(vis),
    });

    return {
      rowIndex: Math.max(0, Math.min(rowIndex, pattern.length - 1)),
      channelIndex,
      noteColumnIndex: hit.noteColumnIndex,
      columnType: hit.columnType as CursorPosition['columnType'],
      digitIndex: hit.digitIndex,
      effectColumnIndex: hit.effectColumnIndex,
      knobBar,
    };
  }, [pattern, dimensions.height, scrollLeft, channelOffsets, channelWidths, numChannels, fitScale, channelContent, laneReserve, knobBarsOf]);

  const isScratchDragRef = useRef(false);
  /** The cell a dragged instrument is over: read by the main-thread renderer, posted to the worker. */
  const dragOverRef = useRef<TrackerRenderInput['dragOver']>(null);
  const showDragOver = useCallback((cell: TrackerRenderInput['dragOver']) => {
    dragOverRef.current = cell;
    bridgeRef.current?.post({ type: 'dragOver', cell });
  }, []);

  // Auto-scroll state for drag selection beyond visible edges
  const lastDragClientRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const autoScrollRafRef = useRef<number | null>(null);

  // Document-level handlers for scratch drag (cursor can leave canvas bounds)
  // Use pointer events so touch drag works on iOS/mobile
  useEffect(() => followScratchGrab(isScratchDragRef, getTrackerScratchController), []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();

    // Show cell highlight for internal instrument drags
    const cell = getCellFromCoords(e.clientX, e.clientY);
    if (cell) {
      showDragOver({ channelIndex: cell.channelIndex, rowIndex: cell.rowIndex });
      e.dataTransfer.dropEffect = 'copy';
    } else {
      showDragOver(null);
    }
  }, [getCellFromCoords, showDragOver]);

  const handleDragLeave = useCallback(() => {
    showDragOver(null);
  }, [showDragOver]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    showDragOver(null);

    // Only handle internal instrument drags — let file drops propagate to GlobalDragDropHandler
    const dragData = e.dataTransfer.getData('application/x-devilbox-instrument');
    if (!dragData) return;

    e.preventDefault();
    e.stopPropagation();

    const cell = getCellFromCoords(e.clientX, e.clientY);
    if (!cell) return;

    try {
      const { id } = JSON.parse(dragData);
      // Set instrument at this cell
      useTrackerStore.getState().setCell(cell.channelIndex, cell.rowIndex, {
        instrument: id
      });
      haptics.success();
    } catch (err) {
      console.error('[PatternEditor] Drop failed:', err);
    }
  }, [getCellFromCoords]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return; // Only left click / primary pointer

    // Ignore clicks that originated inside a context menu, automation lane,
    // or any other floating overlay. Without this, clicking "Copy Cell" would
    // also be interpreted as a click on whichever pattern row sits behind the
    // menu, and dragging in an automation lane would scratch-scroll the
    // pattern instead of drawing the curve.
    const target = e.target as Element | null;
    if (target?.closest?.('[data-context-menu], [data-automation-lane]')) return;

    // FORMAT MODE: own hit-test (pattern may be undefined)
    if (!isMobile && isFormatMode && formatChannels && formatColumns) {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;

      // Find channel
      let chIdx = -1;
      for (let ch = 0; ch < channelOffsets.length; ch++) {
        const absX = channelOffsets[ch];
        if (relX >= absX && relX < absX + (channelWidths[ch] ?? 0)) {
          chIdx = ch;
          break;
        }
      }
      if (chIdx < 0) return;

      // Find row (center-scroll logic matching the renderer)
      const numRows = formatChannels[chIdx]?.patternLength ?? 0;
      const containerHeight = container.clientHeight;
      const ROW_H = rowHeightRef.current;
      const currentDisplayRow = resolveScrollRow(formatIsPlayingRef.current, useEditorStore.getState().followPlayback, formatCurrentRowRef.current, formatCursor.rowIndex);
      const centerLineTop = editRowTop(containerHeight, ROW_H, referenceHeightRef.current);
      const rowOffset = Math.floor((relY - centerLineTop) / ROW_H);
      const rowIdx = Math.max(0, Math.min(numRows - 1, currentDisplayRow + rowOffset));

      // Find column
      const chCols = formatChannels[chIdx]?.columns ?? formatColumns;
      const localX = (relX - channelOffsets[chIdx]) / fitScale; // scale-1 px, as the renderer lays columns out
      const lefts = formatColumnLefts(chCols, channelWidths[chIdx] / fitScale, CHAR_WIDTH);
      // Last column whose left edge (less half the gap) is at or before the click.
      let colIdx = 0;
      for (let ci = 1; ci < chCols.length; ci++) if (localX >= lefts[ci] - 2) colIdx = ci;

      setFormatCursor({ channelIndex: chIdx, rowIndex: rowIdx, columnIndex: colIdx });
      onFormatRowClickRef.current?.(rowIdx, chIdx);
      containerRef.current?.focus({ preventScroll: true });
      return;
    }

    const cell = getCellFromCoords(e.clientX, e.clientY);
    if (!cell) return;

    // During playback, pointer drag = grab scratch (hand on record, vinyl physics)
    // Works on both desktop and mobile/iOS touch
    const isPlaying = useTransportStore.getState().isPlaying && playheadInPane(pane);

    if (isPlaying && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      const scratch = getTrackerScratchController();
      const activated = scratch.onGrabStart(e.clientY, performance.now());
      if (activated) {
        isScratchDragRef.current = true;
        e.preventDefault(); // Prevent text selection / touch gestures during scratch drag
        return;
      }
    }

    // Selection and cursor movement — desktop only (mobile uses touch gestures)
    if (isMobile) return;

    const cursorStore = useCursorStore.getState();

    if (e.shiftKey) {
      cursorStore.updateSelection(cell.channelIndex, cell.rowIndex);
    } else {
      cursorStore.moveCursorToRow(cell.rowIndex);
      cursorStore.moveCursorToChannelAndColumn(cell.channelIndex, cell.columnType as any, cell.noteColumnIndex, cell.digitIndex);
      cursorStore.startSelection();
    }

    setIsDragging(true);
  }, [isMobile, getCellFromCoords, fitScale]);

  // A knob bar has its own tag (LaneHoverTag): one box at the pointer, not two.
  const cellForEffectHelp = useCallback((x: number, y: number) => { const hit = getCellFromCoords(x, y); return hit?.knobBar === undefined ? hit : null; }, [getCellFromCoords]);
  const { onHoverMove, onHoverEnd, tooltip: effectHoverTooltip } = useEffectCellHover(
    cellForEffectHelp,
    (ch, row) => pattern?.channels[ch]?.rows[row],
    songHoverDescriber,
    (ch, row, columnType, slot) => namedEffectDescription(pattern?.channels[ch], row, columnType, slot),
  );

  const handleMouseMove = useCallback((e: React.MouseEvent | PointerEvent) => {
    onHoverMove(e);
    // Scratch drag handled by document-level listener (supports dragging outside canvas)
    if (isScratchDragRef.current) return;

    if (!isDragging || isMobile) return;

    // Store last mouse position for auto-scroll rAF loop
    lastDragClientRef.current = { x: e.clientX, y: e.clientY };

    const cell = getCellFromCoords(e.clientX, e.clientY);
    if (!cell) return;

    useCursorStore.getState().updateSelection(cell.channelIndex, cell.rowIndex, cell.columnType as any, cell.noteColumnIndex);
  }, [isDragging, isMobile, getCellFromCoords, onHoverMove]);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const handleMouseUp = useCallback(() => {
    // Scratch drag ended by document-level listener
    if (isScratchDragRef.current) return;
    if (isDragging) {
      stopAutoScroll();
      setIsDragging(false);
    }
  }, [isDragging, stopAutoScroll]);

  // Document-level pointer tracking during drag selection.
  // Enables auto-scroll when the mouse moves beyond the top/bottom edge.
  useEffect(() => {
    if (!isDragging || isMobile) return;

    const EDGE_ZONE = 40; // px from container edge to trigger auto-scroll
    let lastScrollTime = 0;

    const onDocMove = (e: PointerEvent) => {
      if (isScratchDragRef.current) return;
      lastDragClientRef.current = { x: e.clientX, y: e.clientY };

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;

      const relativeY = e.clientY - rect.top;
      const h = rect.height;

      // Inside the safe zone — normal selection update, no auto-scroll needed
      if (relativeY >= EDGE_ZONE && relativeY <= h - EDGE_ZONE) {
        stopAutoScroll();
        const cell = getCellFromCoords(e.clientX, e.clientY);
        if (cell) {
          useCursorStore.getState().updateSelection(cell.channelIndex, cell.rowIndex, cell.columnType as any, cell.noteColumnIndex);
        }
        return;
      }

      // Near or beyond an edge — start auto-scroll if not already running
      if (autoScrollRafRef.current === null) {
        const scrollStep = () => {
          if (!containerRef.current) return;
          const now = performance.now();
          // Throttle to ~20 rows/sec max for controllable scrolling
          if (now - lastScrollTime < 50) {
            autoScrollRafRef.current = requestAnimationFrame(scrollStep);
            return;
          }
          lastScrollTime = now;

          const r = containerRef.current.getBoundingClientRect();
          const { x: mx, y: my } = lastDragClientRef.current;
          const ry = my - r.top;
          const cursor = cursorRef.current;

          if (!pattern) { autoScrollRafRef.current = null; return; }

          let targetRow = cursor.rowIndex;
          if (ry < EDGE_ZONE) {
            // Scroll up — speed increases with distance beyond edge
            const intensity = Math.ceil((EDGE_ZONE - ry) / (EDGE_ZONE / 3));
            targetRow = Math.max(0, cursor.rowIndex - intensity);
          } else if (ry > r.height - EDGE_ZONE) {
            // Scroll down
            const intensity = Math.ceil((ry - (r.height - EDGE_ZONE)) / (EDGE_ZONE / 3));
            targetRow = Math.min(pattern.length - 1, cursor.rowIndex + intensity);
          } else {
            // Mouse moved back to safe zone — stop
            autoScrollRafRef.current = null;
            return;
          }

          if (targetRow !== cursor.rowIndex) {
            const cursorStore = useCursorStore.getState();
            cursorStore.moveCursorToRow(targetRow);
            // Extend selection to the edge row at the current horizontal position
            const cell = getCellFromCoords(mx, my);
            if (cell) {
              cursorStore.updateSelection(cell.channelIndex, cell.rowIndex, cell.columnType as any, cell.noteColumnIndex);
            } else {
              // Mouse is outside horizontal bounds — extend to the scrolled row keeping last channel
              const sel = cursorStore.selection;
              if (sel) cursorStore.updateSelection(sel.endChannel, targetRow);
            }
          }

          autoScrollRafRef.current = requestAnimationFrame(scrollStep);
        };
        autoScrollRafRef.current = requestAnimationFrame(scrollStep);
      }
    };

    const onDocUp = () => {
      stopAutoScroll();
      setIsDragging(false);
    };

    document.addEventListener('pointermove', onDocMove);
    document.addEventListener('pointerup', onDocUp);
    return () => {
      stopAutoScroll();
      document.removeEventListener('pointermove', onDocMove);
      document.removeEventListener('pointerup', onDocUp);
    };
  }, [isDragging, isMobile, getCellFromCoords, stopAutoScroll, pattern]);

  const handleLongPress = useCallback((x: number, y: number) => {
    if (!isMobile) return;
    
    const cell = getCellFromCoords(x, y);
    if (!cell) return;

    const cursorStore = useCursorStore.getState();
    cursorStore.moveCursorToRow(cell.rowIndex);
    cursorStore.moveCursorToChannelAndColumn(cell.channelIndex, cell.columnType as any, cell.noteColumnIndex);
    cursorStore.startSelection();
    
    haptics.heavy();
    useUIStore.getState().setStatusMessage('BLOCK START');
  }, [isMobile, getCellFromCoords]);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    // preventScroll: true — focusing the container must NEVER cause the
    // browser to auto-scroll a parent (which makes the pattern editor
    // appear to "jump" when the menu opens)
    containerRef.current?.focus({ preventScroll: true });

    // Format mode: use same hit-test as handleMouseDown (no scrollLeft)
    if (isFormatMode && formatChannels && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      let chIdx = -1;
      for (let ch = 0; ch < channelOffsets.length; ch++) {
        if (relX >= channelOffsets[ch] && relX < channelOffsets[ch] + (channelWidths[ch] ?? 0)) {
          chIdx = ch;
          break;
        }
      }
      const ROW_H = rowHeightRef.current;
      const centerLineTop = editRowTop(containerRef.current.clientHeight, ROW_H, referenceHeightRef.current);
      const currentDisplayRow = resolveScrollRow(formatIsPlayingRef.current, useEditorStore.getState().followPlayback, formatCurrentRowRef.current, formatCursor.rowIndex);
      const rowOffset = Math.floor((relY - centerLineTop) / ROW_H);
      const rowIndex = Math.max(0, currentDisplayRow + rowOffset);
      const channelIndex = chIdx >= 0 ? chIdx : 0;
      cellContextMenu.openMenu(e, rowIndex, channelIndex);
      return;
    }

    // Standard mode — use cursor position for channel/row.
    // The contextmenu event's clientX is offset when Chrome DevTools is docked
    // (Chrome bug: coordinates include DevTools panel width). The cursor position
    // is always correct since it's set by pointerdown which has reliable coordinates.
    const cursor = cursorRef.current;
    cellContextMenu.openMenu(e, cursor.rowIndex, cursor.channelIndex);
  }, [getCellFromCoords, cellContextMenu, isFormatMode, formatChannels, channelOffsets, channelWidths]);

  // ── Format mode: copy rows from selection (or current row) to clipboard ──
  const formatCopySelection = useCallback(() => {
    if (!formatColumns || !formatChannels) return;
    const ch = formatChannels[formatCursor.channelIndex];
    if (!ch) return;
    const chCols = ch.columns ?? formatColumns;
    const sel = formatSelection;
    const startRow = sel ? sel.startRow : formatCursor.rowIndex;
    const endRow = sel ? sel.endRow : formatCursor.rowIndex;
    const startCol = sel ? sel.startCol : 0;
    const endCol = sel ? sel.endCol : chCols.length - 1;
    const clipboard: Record<string, number>[] = [];
    for (let r = startRow; r <= endRow; r++) {
      const row = ch.rows[r];
      if (!row) { clipboard.push({}); continue; }
      const entry: Record<string, number> = {};
      for (let c = startCol; c <= endCol; c++) {
        const colDef = chCols[c];
        if (colDef) entry[colDef.key] = row[colDef.key] ?? (colDef.emptyValue ?? 0);
      }
      clipboard.push(entry);
    }
    formatClipboardRef.current = clipboard;
    const rowCount = endRow - startRow + 1;
    useUIStore.getState().setStatusMessage(`COPIED ${rowCount} ROW${rowCount > 1 ? 'S' : ''}`);
  }, [formatColumns, formatChannels, formatCursor, formatSelection]);

  // ── Format mode: clear cells in selection (or current row) ──
  const formatClearSelection = useCallback(() => {
    if (!formatColumns || !formatChannels || !onFormatCellChange) return;
    const chCols = formatChannels[formatCursor.channelIndex]?.columns ?? formatColumns;
    const sel = formatSelection;
    const startRow = sel ? sel.startRow : formatCursor.rowIndex;
    const endRow = sel ? sel.endRow : formatCursor.rowIndex;
    const startCol = sel ? sel.startCol : 0;
    const endCol = sel ? sel.endCol : chCols.length - 1;
    const chIdx = formatCursor.channelIndex;
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const colDef = chCols[c];
        if (colDef && !colDef.readOnly) onFormatCellChange(chIdx, r, colDef.key, colDef.emptyValue ?? 0);
      }
    }
  }, [formatColumns, formatChannels, formatCursor, formatSelection, onFormatCellChange]);

  // ── Format mode: transpose note cells in the selection (or the current cell) ──
  // The global transposeSelection command writes the TrackerStore pattern directly, which is
  // only a VIEW of a format's WASM state — so it never reaches the module. This routes each
  // affected note cell through onFormatCellChange (the format's WASM writeback), matching the
  // single-cell (Ctrl+Arrow) and whole-channel (context menu) transpose paths.
  const formatTransposeSelection = useCallback((semitones: number) => {
    if (!formatColumns || !formatChannels || !onFormatCellChange) return;
    const chIdx = formatCursor.channelIndex;
    const ch = formatChannels[chIdx];
    const chCols = ch?.columns ?? formatColumns;
    const sel = formatSelection;
    const startRow = sel ? sel.startRow : formatCursor.rowIndex;
    const endRow = sel ? sel.endRow : formatCursor.rowIndex;
    const startCol = sel ? sel.startCol : formatCursor.columnIndex;
    const endCol = sel ? sel.endCol : formatCursor.columnIndex;
    let changed = 0;
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const colDef = chCols[c];
        if (!colDef || colDef.type !== 'note') continue;
        const note = ch?.rows[r]?.[colDef.key] ?? 0;
        const newNote = transposeFormatNote(note, semitones);
        if (newNote !== null) { onFormatCellChange(chIdx, r, colDef.key, newNote); changed++; }
      }
    }
    if (changed > 0) useUIStore.getState().setStatusMessage(`TRANSPOSE ${semitones > 0 ? '+' : ''}${semitones}`);
  }, [formatColumns, formatChannels, formatCursor, formatSelection, onFormatCellChange]);

  // ── Format mode: paste clipboard at cursor position ──
  const formatPasteClipboard = useCallback(() => {
    if (!formatColumns || !formatChannels || !onFormatCellChange) return;
    const clipboard = formatClipboardRef.current;
    if (clipboard.length === 0) {
      useUIStore.getState().setStatusMessage('CLIPBOARD EMPTY');
      return;
    }
    const ch = formatChannels[formatCursor.channelIndex];
    if (!ch) return;
    const numRows = ch.patternLength;
    const pasted = pasteFormatRows(clipboard, ch.columns ?? formatColumns, formatCursor.channelIndex, formatCursor.rowIndex, numRows, onFormatCellChange);
    useUIStore.getState().setStatusMessage(`PASTED ${pasted} ROW${pasted > 1 ? 'S' : ''}`);
  }, [formatColumns, formatChannels, formatCursor, onFormatCellChange]);

  // The key handler lives in formatKeyboard.ts and listens on the window while this canvas shows a format, so
  // clicking REC (or any button) never strands editing.
  const formatHostRef = useRef<FormatKeyHost | null>(null);
  formatHostRef.current = isFormatMode && formatColumns && formatChannels ? {
    columns: formatColumns,
    channels: formatChannels,
    isPlaying: () => formatIsPlayingRef.current,
    alwaysWrites: formatSeparateEditor,
    playbackRow: () => formatCurrentRowRef.current ?? 0,
    getCursor: () => formatCursorRef.current,
    setCursor: setFormatCursor,
    getSelection: () => formatSelectionRef.current,
    setSelection: (n) => {
      const v = typeof n === 'function' ? n(formatSelectionRef.current) : n;
      formatSelectionRef.current = v;
      setFormatSelection(v);
    },
    onCellChange: onFormatCellChange,
    onKey: onFormatKey,
    copy: formatCopySelection,
    clearSelection: formatClearSelection,
    paste: formatPasteClipboard,
    transpose: formatTransposeSelection,
    hexTyped: formatHexTypedRef,
    heldArrow: formatHeldArrowRef,
    arrowRaf: formatArrowRafRef,
  } : null;
  useEffect(() => {
    if (!isFormatMode) return;
    return attachFormatKeyboard(() =>
      (formatKeyOwnedBy(containerRef.current, separateEditorRef.current) ? formatHostRef.current : null));
  }, [isFormatMode]);

  // Handle tap on pattern canvas - move cursor to tapped cell
  const handlePatternTap = useCallback((tapX: number, tapY: number) => {
    if (!pattern || !isMobile || !containerRef.current || !canvasRef.current) return;

    // Get container bounds
    const rect = containerRef.current.getBoundingClientRect();
    const relativeX = tapX - rect.left; // No horizontal scroll on mobile
    const relativeY = tapY - rect.top + containerRef.current.scrollTop;

    // On mobile, there's no channel header, so no offset needed
    const rowIndex = Math.floor(relativeY / rowHeightRef.current);

    // Calculate channel width - must match render() layout
    const cw = mobileCanvas ? M_CHAR_WIDTH : CHAR_WIDTH;
    const lnw = mobileCanvas ? M_LINE_NUMBER_WIDTH : lnwPx;
    const noteWidth = cw * 3 + 4;
    const firstCell = pattern.channels[0]?.rows[0];
    const moreDigits = (pattern.channels[0]?.channelMeta?.instrumentDigits ?? 2) - 2; // SunVox module numbers above 99
    const hasAcid = hasTd3FlagColumns(firstCell);
    const hasProb = firstCell?.probability !== undefined;
    const mixVis = effectiveColumnVisibility();
    const paramWidth = cw * (10 + moreDigits) + 16
      + (hasAcid ? td3FlagBlockWidth(cw) : 0)
      + (hasProb ? cw * 2 + 4 : 0)
      + mixBlockWidth(cw, mixVis)
      + cw * 2 + 4; // Automation column
    const channelWidth = noteWidth + paramWidth + 20 + 20; // +20 for automation lane visual space

    let channelIndex = 0;
    let localX = relativeX - lnw;
    if (relativeX > lnw) {
      channelIndex = Math.floor(localX / channelWidth);
      channelIndex = Math.max(0, Math.min(channelIndex, pattern.channels.length - 1));
      localX = localX % channelWidth;
    } else {
      // Tap on line numbers - just select note of channel 0
      channelIndex = 0;
      localX = -1; // Force note column
    }

    // Determine column type within the channel
    let columnType: 'note' | 'instrument' | 'volume' | 'effTyp' | 'effVal' | 'effTyp2' | 'effVal2' | 'flag1' | 'flag2' | 'flag3' | 'flag4' | 'probability' | MixColumn = 'note';
    
    // Column layout (offsets matching getParamCanvas):
    // note (noteWidth) -> 8px gap -> inst(2) -> 4gap -> vol(2) -> 4gap -> eff(1+2) -> 4gap -> eff2(1+2) -> 4gap
    if (localX < noteWidth + 4) {
      columnType = 'note';
    } else {
      const xAfterNote = localX - (noteWidth + 8);
      // The layout below counts a two-digit instrument; a tap past its second digit steps back over the further ones.
      const xInParams = xAfterNote < CHAR_WIDTH * 2 ? xAfterNote : Math.max(CHAR_WIDTH * 2, xAfterNote - cw * moreDigits);
      const mixCols = shownMixColumns(mixVis);
      const xInMix = xInParams - (CHAR_WIDTH * 10 + 16 + (hasAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0) + (hasProb ? CHAR_WIDTH * 2 + 4 : 0));

      if (mixCols.length > 0 && xInMix >= 0) {
        columnType = mixCols[Math.min(mixCols.length - 1, Math.floor(xInMix / mixColumnWidth(CHAR_WIDTH)))];
      }
      // inst(2) +4gap -> 0 to CW*2+4
      else if (xInParams < CHAR_WIDTH * 2 + 4) {
        columnType = 'instrument';
      } 
      // vol(2) +4gap -> CW*2+4 to CW*4+8
      else if (xInParams < CHAR_WIDTH * 4 + 8) {
        columnType = 'volume';
      }
      // eff(1+2) +4gap -> CW*4+8 to CW*7+12
      else if (xInParams < CHAR_WIDTH * 7 + 12) {
        columnType = 'effTyp'; // Snap to type first
      }
      // eff2(1+2) +4gap -> CW*7+12 to CW*10+16
      else if (xInParams < CHAR_WIDTH * 10 + 16) {
        columnType = 'effTyp2';
      }
      // acid columns (if present)
      else if (hasAcid && xInParams < CHAR_WIDTH * 10 + 16 + td3FlagBlockWidth(CHAR_WIDTH)) {
        columnType = td3FlagColumnAt(xInParams - (CHAR_WIDTH * 10 + 16), CHAR_WIDTH);
      }
      // probability (if present)
      else if (hasProb) {
        columnType = 'probability';
      }
    }

    // Clamp row to valid range
    const validRow = Math.max(0, Math.min(rowIndex, pattern.length - 1));

    // Move cursor to tapped position
    const cursorStore = useCursorStore.getState();
    const currentSelection = cursorStore.selection;

    if (currentSelection) {
      // If we already have a selection, tapping a new cell extends it
      cursorStore.updateSelection(channelIndex, validRow);
      haptics.soft();
      useUIStore.getState().setStatusMessage('BLOCK UPDATED');
    } else {
      // Normal move behavior
      cursorStore.moveCursorToRow(validRow);
      cursorStore.moveCursorToChannelAndColumn(channelIndex, columnType as any);
    }
  }, [pattern, isMobile, moveCursorToChannelAndColumn]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    if (!containerRef.current) return;

    // During playback, the native wheel handler (useEffect below) routes to
    // TrackerScratchController. Don't also scroll rows — that would fight.
    if (useTransportStore.getState().isPlaying && playheadInPane(pane)) return;
    
    // Vertical scroll moves rows
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const rows = Math.round(e.deltaY / 20);
      if (rows !== 0) {
        const cursor = cursorRef.current;
        const newRow = Math.max(0, Math.min(pattern.length - 1, cursor.rowIndex + rows));
        movePaneToRow(pane, newRow);
      }
    }
  }, [pattern?.length]);

  // Mobile swipe handlers for pattern data (column navigation)
  const handleDataSwipeLeft = useCallback(() => {
    if (!pattern || !isMobile) return;
    
    const cursor = cursorRef.current;
    const mobileChannelIndex = cursor.channelIndex;
    
    // The cursor store's drawn-column list: the swipe never lands on a column the grid hides.
    const columnOrder = [...new Set(channelColumns(pattern, mobileChannelIndex).map((c) => c.type))];

    const currentIndex = columnOrder.indexOf(cursor.columnType);
    
    // If we're not at the last column, move to next column
    if (currentIndex !== -1 && currentIndex < columnOrder.length - 1) {
      useCursorStore.getState().moveCursorToColumn(columnOrder[currentIndex + 1]);
    } else {
      // Move to next channel's note column
      const nextChannel = Math.min(pattern.channels.length - 1, mobileChannelIndex + 1);
      if (nextChannel !== mobileChannelIndex) {
        moveCursorToChannelAndColumn(nextChannel, 'note');
      }
    }
  }, [pattern, isMobile, moveCursorToChannelAndColumn]);

  const handleDataSwipeRight = useCallback(() => {
    if (!pattern || !isMobile) return;
    
    const cursor = cursorRef.current;
    const mobileChannelIndex = cursor.channelIndex;
    
    // The cursor store's drawn-column list: the swipe never lands on a column the grid hides.
    const columnOrder = [...new Set(channelColumns(pattern, mobileChannelIndex).map((c) => c.type))];

    const currentIndex = columnOrder.indexOf(cursor.columnType);
    
    // If we're not at the first column (note), move to previous column
    if (currentIndex > 0) {
      useCursorStore.getState().moveCursorToColumn(columnOrder[currentIndex - 1]);
    } else {
      // Move to previous channel's last column (typically effParam2 or probability)
      const prevChannel = Math.max(0, mobileChannelIndex - 1);
      if (prevChannel !== mobileChannelIndex) {
        const prevColumns = channelColumns(pattern, prevChannel);
        moveCursorToChannelAndColumn(prevChannel, prevColumns[prevColumns.length - 1]?.type ?? 'note');
      }
    }
  }, [pattern, isMobile, moveCursorToChannelAndColumn]);

  // Mobile swipe handlers for channel header (direct channel jump)
  const handleHeaderSwipeLeft = useCallback(() => {
    if (!pattern || !isMobile) return;
    const nextChannel = Math.min(pattern.channels.length - 1, mobileChannelIndex + 1);
    if (nextChannel !== mobileChannelIndex) {
      moveCursorToChannelAndColumn(nextChannel, 'note');
    }
  }, [pattern, isMobile, mobileChannelIndex, moveCursorToChannelAndColumn]);

  const handleHeaderSwipeRight = useCallback(() => {
    if (!pattern || !isMobile) return;
    const prevChannel = Math.max(0, mobileChannelIndex - 1);
    if (prevChannel !== mobileChannelIndex) {
      moveCursorToChannelAndColumn(prevChannel, 'note');
    }
  }, [pattern, isMobile, mobileChannelIndex, moveCursorToChannelAndColumn]);

  const patternGestures = useMobilePatternGestures({
    onSwipeLeft: handleDataSwipeLeft,
    onSwipeRight: handleDataSwipeRight,
    onSwipeUp: handleSwipeUp,
    onSwipeDown: handleSwipeDown,
    onTap: handlePatternTap,
    onLongPress: handleLongPress,
    onScroll: handleScroll,
    onHorizontalScroll: handleHorizontalScroll,
    onTouchStart: () => {
      horizontalAccumulatorRef.current = 0;
    },
    swipeThreshold: 30, // Lower threshold for better mobile responsiveness
    enabled: isMobile,
  });

  // Channel header gestures for mobile
  const channelHeaderGestures = useMobilePatternGestures({
    onSwipeLeft: handleHeaderSwipeLeft,
    onSwipeRight: handleHeaderSwipeRight,
    enabled: isMobile,
  });

  // Theme — only needed for the 'ready' init message
  const currentThemeId = useThemeStore((state) => state.currentThemeId);
  const themeMode = useThemeStore((state) => state.themeMode); // the drafts page preview mode swaps the resolved colours
  const getCurrentTheme = useThemeStore((state) => state.getCurrentTheme);
  const formatThemeKeys = useThemeStore((state) => (formatThemeActive(state) ? state.activeFormatKeys : null));
  const instrumentColorsKey = useInstrumentColorsKey(); // repost the theme when an instrument's colour changes
  const instrumentColors = useInstrumentColorTable();
  // THE channel colour: its own, else its role's (Settings > Channel Role Colors). Header, grid tint and VU meters.
  const channelRoleColorsOn = useSettingsStore(s => s.channelRoleColors);
  const { colorOf: channelColorOf, accentOf: channelAccentOf } = useChannelColorOf();
  const roleColors = channelRoleColorsOn ? pattern?.channels.map((_, i) => channelColorOf(i)) : undefined;
  const roleColorsRef = useRef(roleColors);
  roleColorsRef.current = roleColors;
  // Format mode: one meter per format column; only pattern-backed columns have a channel colour.
  const vuColorList = isFormatMode
    ? formatChannels?.map((ch, i) => (ch.isPatternChannel ? channelAccentOf(i, pattern?.channels[i]?.color) : undefined))
    : pattern?.channels.map((c, i) => channelAccentOf(i, c.color));
  const vuColorsKey = vuColorList?.join() ?? '';
  // Stable across renders while the colours hold, so the memoised VU overlay does not re-render every frame.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const vuChannelColors = useMemo(() => vuColorList, [vuColorsKey]);

  // Visual Parameter Editor state
  const [parameterEditorState, setParameterEditorState] = useState<{
    isOpen: boolean;
    field: 'volume' | 'effect' | 'effectParam';
    channelIndex: number;
    startRow: number;
    endRow: number;
  } | null>(null);

  // Handler for opening parameter editor from context menu
  const handleOpenParameterEditor = useCallback((field: 'volume' | 'effect' | 'effectParam') => {
    if (!pattern) return;
    const cursor = cursorRef.current;
    const selection = useCursorStore.getState().selection;
    const channelIdx = cellContextMenu.cellInfo?.channelIndex ?? cursor.channelIndex;
    // Use selection if available, otherwise use 16 rows from current position
    const start = selection?.startRow ?? cursor.rowIndex;
    const end = selection?.endRow ?? Math.min(cursor.rowIndex + 15, pattern.length - 1);

    setParameterEditorState({
      isOpen: true,
      field,
      channelIndex: channelIdx,
      startRow: start,
      endRow: end,
    });
    cellContextMenu.closeMenu();
  }, [cellContextMenu, cellContextMenu.cellInfo, cellContextMenu.cellInfo?.channelIndex, pattern]);

  // The worker gets the lanes when curves, a chosen lane (channelLanes), the edited or pointed-at
  // lane, the song lane's width or a pattern's id or length change, never per frame.
  const editingLane = useAutomationStore(s => s.editingLane);
  const laneHoverRef = useRef<{ channelIndex: number; parameter: string } | null>(null);
  const sendLanesRef = useRef<() => void>(() => {});
  const onLaneHover = useCallback((lane: { channelIndex: number; parameter: string } | null) => {
    laneHoverRef.current = lane;
    sendLanesRef.current();
  }, []);
  useEffect(() => {
    let shape = '';
    const send = () => {
      const a = useAutomationStore.getState();
      const patterns = useTrackerStore.getState().patterns;
      shape = a.curves.length ? patterns.map((p) => `${p.id}:${p.length}`).join() : '';
      const next = lanesOn || knobBarsOn
        ? buildLanesSnapshot(patterns, a.curves, a.channelLanes, a.editingLane, { hover: laneHoverRef.current, songLaneWidth: globalLanePx, knobBars: knobBarsOn, knobBarsOnly: !lanesOn })
        : null;
      if (next === null && lanesSnapshotRef.current === null) return;
      lanesSnapshotRef.current = next;
      bridgeRef.current?.post({ type: 'lanes', lanes: next });
    };
    sendLanesRef.current = send;
    send();
    if (!lanesOn && !knobBarsOn) return;
    const unsubCurves = useAutomationStore.subscribe((s, prev) => {
      if (s.curves !== prev.curves || s.channelLanes !== prev.channelLanes || s.editingLane !== prev.editingLane) send();
    });
    const unsubPatterns = useTrackerStore.subscribe((s, prev) => {
      // Note edits replace `patterns` too: only a new id or length moves a lane, and only a song with curves has any.
      if (s.patterns === prev.patterns || useAutomationStore.getState().curves.length === 0) return;
      if (s.patterns.map((p) => `${p.id}:${p.length}`).join() !== shape) send();
    });
    return () => { unsubCurves(); unsubPatterns(); };
  }, [lanesOn, knobBarsOn, globalLanePx]);
  // Editing a lane belongs to the pattern it was started in, and ends when the lanes are hidden.
  const lanesShown = showAutomationLanes && !hideAutoLanesProp;
  useEffect(() => () => { useAutomationStore.getState().setEditingLane(null); }, [pattern?.id, lanesShown, paneActive]);

  // Voice to Notes ghost notes: forward the preview to the worker renderer on
  // every change (the main-thread renderer reads the store each frame).
  useEffect(() => {
    const send = (preview: ReturnType<typeof useVoicePreviewStore.getState>['preview']) =>
      bridgeRef.current?.post({ type: 'previewCells', preview });
    send(useVoicePreviewStore.getState().preview);
    return useVoicePreviewStore.subscribe((s, prev) => {
      if (s.preview !== prev.preview) send(s.preview);
    });
  }, []);

  // Notify worker when theme changes
  useEffect(() => {
    bridgeRef.current?.post({ type: 'theme', theme: snapshotTheme() });
    if (isFormatMode) requestLayoutPost(); // format columns take their colours from the format palette
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentThemeId, themeMode, formatThemeKeys, instrumentColorsKey]);

  // Folded effect columns make the channels unequal, so the real offset of the cursor's channel is the scroll target.
  const foldedScrollX = drawnEffectCols ? Math.max(0, (channelOffsets[mobileChannelIndex] ?? 0) - lnwCanvasPx) : null;
  // Center current channel on mobile
  useEffect(() => {
    if (channelsInSight && pattern) {
      // Several channels are in sight: the grid moves only when the cursor's channel is not.
      const target = keepChannelInSight(scrollLeftRef.current, (channelOffsets[mobileChannelIndex] ?? lnwCanvasPx) - lnwCanvasPx,
        channelWidths[mobileChannelIndex] ?? 0, dimensions.width - lnwCanvasPx, totalChannelsWidth);
      scrollLeftRef.current = target;
      layoutOut.scrollLeft = target; notifyChannelLayout();
      bridgeRef.current?.post({ type: 'scroll', x: target });
      setScrollLeft(target);
      return;
    }
    if (isMobile && pattern) {
      const noteWidth = CHAR_WIDTH * 3 + 4;
      const firstCell = pattern.channels[0]?.rows[0];
      const hasAcid = hasTd3FlagColumns(firstCell);
      const hasProb = firstCell?.probability !== undefined;
      const paramWidth = CHAR_WIDTH * 10 + 16
        + (hasAcid ? td3FlagBlockWidth(CHAR_WIDTH) : 0)
        + (hasProb ? CHAR_WIDTH * 2 + 4 : 0)
        + mixBlockWidth(CHAR_WIDTH, effectiveColumnVisibility())
        + CHAR_WIDTH * 2 + 4;
      const channelWidth = noteWidth + paramWidth + 20 + 20;
      
      // Calculate target scroll to center the channel
      // Never past the last channel: a wide screen (tablet) shows every channel that fits, not the cursor's alone.
      const targetScroll = phoneChannelScroll(foldedScrollX ?? mobileChannelIndex * channelWidth, lnwCanvasPx + totalChannelsWidth, dimensions.width);
      scrollLeftRef.current = targetScroll;
      layoutOut.scrollLeft = targetScroll; notifyChannelLayout();
      bridgeRef.current?.post({ type: 'scroll', x: targetScroll });
      setScrollLeft(targetScroll);
    }
    // layoutOut is a module object or a ref's, the same for the life of the pane.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, mobileChannelIndex, pattern, foldedScrollX, lnwCanvasPx, totalChannelsWidth, dimensions.width, channelsInSight, channelOffsets, channelWidths]);

  // Desktop: follow the cursor horizontally when Tab / arrows move it to a
  // channel that is currently off-screen. Without this the cursor can leave the
  // visible area on Tab. Keyed on activeChannelIndex (the cursor's channel) so
  // it fires on channel changes only, not on every wheel scroll.
  const [followChannelGate] = useState(createChannelFollowGate);
  useEffect(() => {
    if (isMobile || allChannelsFit || !pattern) return;
    const container = containerRef.current;
    if (!container) return;
    const ch = openChannel >= 0 ? openChannel : activeChannelIndex;
    if (ch < 0 || ch >= channelOffsets.length) return;
    if (!followChannelGate(ch)) return;

    const channelLeft = channelOffsets[ch] - lnwPx;
    const channelWidth = channelWidths[ch] ?? 0;
    const viewWidth = container.clientWidth - lnwPx;
    const maxScroll = Math.max(0, lnwPx + totalChannelsWidth + addChannelPx - container.clientWidth);

    const next = computeChannelFollowScroll(
      channelLeft,
      channelWidth,
      scrollLeftRef.current,
      viewWidth,
      maxScroll,
    );
    if (next === scrollLeftRef.current) return;

    scrollLeftRef.current = next;
    layoutOut.scrollLeft = next; notifyChannelLayout();
    bridgeRef.current?.post({ type: 'scroll', x: next });
    setScrollLeft(next);
    if (headerScrollRef.current) headerScrollRef.current.scrollLeft = next;
    if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = next;
    // scrollLeftRef read (not scrollLeft state) to avoid re-firing on scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChannelIndex, openChannel, isMobile, allChannelsFit, pattern, channelOffsets, channelWidths, totalChannelsWidth, dimensions.width]);

  // Snapshot helpers — produce serializable snapshots from stores for the worker
  const snapshotTheme = useCallback((): ThemeSnapshot => gridThemeSnapshot(getCurrentTheme()), [getCurrentTheme]);

  const snapshotUI = useCallback((): UIStateSnapshot => {
    const ui = useUIStore.getState();
    const settings = useSettingsStore.getState();
    const editor = useEditorStore.getState();
    const base: UIStateSnapshot = {
      useHex:             ui.useHexNumbers,
      blankEmpty:         ui.blankEmptyCells,
      // A format view has prev/next rows only when it passes the adjacent positions.
      showGhostPatterns:  settings.showGhostPatterns && (!isFormatMode || hasFormatGhosts),
      columnVisibility:   effectiveColumnVisibility(),
      trackerVisualBg:    settings.trackerVisualBg,
      recordMode:         editor.recordMode,
      // From this render's fit scale, not the store copy: the store is published
      // after commit, so the layout posted in the zoom commit would carry the old row height.
      rowHeight:          Math.round((gridRowUnits(getCurrentTheme().layers?.font) ?? 24) * fitScaleRef.current),
      rowHighlightInterval: ui.rowHighlightInterval,
      rowSecondaryHighlightInterval: ui.rowSecondaryHighlightInterval,
      currentRowHighlight: ui.showCurrentRowHighlight,
      showBeatLabels:     ui.showBeatLabels,
      perChannelRowNumbers,
      noteDisplayOffset:  getTrackerReplayer().getSong()?.noteDisplayOffset ?? 0,
      flowFormatId:       useFormatStore.getState().uadePatternLayout?.formatId,
      bookmarks:          editor.bookmarks,
      roleColors:         roleColorsRef.current,
    };
    if (isFormatMode && formatColumns) {
      base.columns = formatColumns.map(toColumnSpec);
    }
    // Auto Dub on: tint each note by the part Auto Dub reads it as, so its aim is visible.
    if (!isFormatMode && useDubStore.getState().autoDubEnabled && settings.showPartColors) {
      const tracker = useTrackerStore.getState();
      base.partTints = songPartTints(tracker.patterns, tracker.patternOrder ?? [], useInstrumentStore.getState().instruments);
    }
    return base;
  }, [isFormatMode, hasFormatGhosts, formatColumns, perChannelRowNumbers]);

  // Per-pattern snapshot cache for worker bridge path
  const workerPatternCacheRef = useRef(new Map<unknown, PatternSnapshot>());

  const snapshotPatterns = useCallback((): PatternSnapshot[] => {
    const state = useTrackerStore.getState();
    const cache = workerPatternCacheRef.current;
    const result = state.patterns.map((p) => {
      const cached = cache.get(p);
      if (cached) return cached;
      const snap: PatternSnapshot = {
        id: p.id,
        length: p.length,
        rowNumbers: sunVoxRowNumbers(p),
        channels: p.channels.map((ch): ChannelSnapshot => ({
          id: ch.id,
          name: ch.name,
          color: ch.color ?? undefined,
          muted: ch.muted,
          solo: ch.solo,
          collapsed: ch.collapsed,
          ownRows: ch.ownRows,
          patternEdges: sunVoxPatternEdges(ch.channelMeta?.sunvoxSource, p.length),
          rowTops: ch.rowTops, rowLanes: ch.rowLanes, textLanes: ch.textLanes, laneEffectCols: ch.laneEffectCols,
          effectCols: formatEffectColumns(gridEffectColumns(ch.channelMeta), activeSongCapabilities().ui),
          effectNotation: ch.channelMeta?.effectNotation,
          effectTexts: namedEffectTexts(ch),
          noteCols: ch.channelMeta?.noteCols,
          noteColDelay: ch.channelMeta?.noteColDelay,
          volumeHex: ch.channelMeta?.volumeHex,
          instrumentDigits: ch.channelMeta?.instrumentDigits,
          rows: ch.rows.map((cell): CellSnapshot => ({
            note: cell.note ?? 0,
            instrument: cell.instrument ?? 0,
            volume: cell.volume ?? 0,
            effTyp: cell.effTyp ?? 0,
            eff: cell.eff ?? 0,
            effTyp2: cell.effTyp2 ?? 0,
            eff2: cell.eff2 ?? 0,
            effTyp3: cell.effTyp3,
            eff3: cell.eff3,
            effTyp4: cell.effTyp4,
            eff4: cell.eff4,
            effTyp5: cell.effTyp5,
            eff5: cell.eff5,
            effTyp6: cell.effTyp6, eff6: cell.eff6, effTyp7: cell.effTyp7, eff7: cell.eff7, effTyp8: cell.effTyp8, eff8: cell.eff8,
            extraNotes: cell.extraNotes,
            flag1: cell.flag1,
            flag2: cell.flag2,
            flag3: cell.flag3,
            flag4: cell.flag4,
            probability: cell.probability,
            ornament: cell.ornament,
            mixPan: cell.mixPan, sendA: cell.sendA, sendB: cell.sendB,
          })),
        })),
      };
      cache.set(p, snap);
      return snap;
    });
    // Evict stale entries
    const livePatterns = new Set(state.patterns);
    for (const key of cache.keys()) {
      if (!livePatterns.has(key as typeof state.patterns[0])) {
        cache.delete(key);
      }
    }
    return result;
  }, []);

  const snapshotFormatPatterns = useCallback((): PatternSnapshot[] => {
    if (!formatColumns || !formatChannels) return [];
    return formatPatternSnapshots(formatChannels, formatColumns, formatGhostChannels);
  }, [formatColumns, formatChannels, formatGhostChannels]);

  const snapshotLayout = useCallback((): ChannelLayoutSnapshot => ({
    offsets: channelOffsets,
    widths:  channelWidths,
    totalWidth: totalChannelsWidth,
    effectCols: drawnEffectCols,
  }), [channelOffsets, channelWidths, totalChannelsWidth, drawnEffectCols]);
  // The worker's init and ready posts are made from callbacks created at mount
  // (init after a setTimeout, ready after the worker boots), when the canvas had
  // not been measured yet: they must read the layout of the latest render, or the
  // columns are drawn at an earlier width's scale while headers and meters use this one.
  const snapshotLayoutRef = useRef(snapshotLayout);
  snapshotLayoutRef.current = snapshotLayout;
  const snapshotUIRef = useRef(snapshotUI);
  snapshotUIRef.current = snapshotUI;

  /** The one message that shapes the grid; every post site uses it so the worker
   *  never sees a partial target (zoom without its layout, size without its scale). */
  const buildLayoutMsg = useCallback((): LayoutMsg => ({
    type: 'layout',
    w: Math.max(1, dimensionsRef.current.width),
    h: Math.max(1, dimensionsRef.current.height),
    referenceH: Math.max(1, gridReferenceHeight()),
    dpr: window.devicePixelRatio || 1,
    scale: fitScaleRef.current,
    uiState: snapshotUIRef.current(),
    channelLayout: snapshotLayoutRef.current(),
  }), []);

  // Channel context menu handlers — work in both normal and format modes
  const handleFillPattern = useCallback((channelIndex: number, generatorType: GeneratorType) => {
    const fmtCh = isFormatMode ? formatChannelsRef.current?.[channelIndex] : undefined;
    const fmtChange = onFormatCellChangeRef.current;
    if (isFormatMode && fmtCh && fmtChange) {
      const generator = GENERATORS[generatorType];
      if (!generator) return;
      const cells = generator.generate({ patternLength: fmtCh.patternLength, instrumentId: 1, note: 49, velocity: 0x40 });
      const cols = fmtCh.columns ?? formatColumns;
      cells.forEach((cell, row) => {
        if (row >= fmtCh.patternLength) return;
        const noteCol = cols?.find(c => c.type === 'note');
        if (noteCol && cell.note) fmtChange(channelIndex, row, noteCol.key, cell.note);
        const insCol = cols?.find(c => c.key === 'instrument');
        if (insCol && cell.instrument) fmtChange(channelIndex, row, insCol.key, cell.instrument);
      });
      return;
    }
    if (!pattern) return;
    const generator = GENERATORS[generatorType];
    if (!generator) return;
    const channel = pattern.channels[channelIndex];
    const instrumentId = channel.instrumentId ?? 1;
    const cells = generator.generate({ patternLength: pattern.length, instrumentId, note: 49, velocity: 0x40 });
    cells.forEach((cell, row) => { setCell(channelIndex, row, cell); });
  }, [pattern, setCell, isFormatMode, formatColumns]);

  const handleClearChannel = useCallback((channelIndex: number) => {
    const fmtCh = isFormatMode ? formatChannelsRef.current?.[channelIndex] : undefined;
    const fmtChange = onFormatCellChangeRef.current;
    if (isFormatMode && fmtCh && fmtChange) {
      const cols = fmtCh.columns ?? formatColumns;
      for (let row = 0; row < fmtCh.patternLength; row++) {
        cols?.forEach(col => { if (!col.readOnly) fmtChange(channelIndex, row, col.key, col.emptyValue ?? 0); });
      }
      useUIStore.getState().setStatusMessage('CHANNEL CLEARED');
      return;
    }
    if (!pattern) return;
    for (let row = 0; row < pattern.length; row++) {
      setCell(channelIndex, row, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 });
    }
    useUIStore.getState().setStatusMessage('CHANNEL CLEARED');
  }, [pattern, setCell, isFormatMode, formatColumns]);

  const handleCopyChannel = useCallback((channelIndex: number) => {
    if (isFormatMode) {
      const fmtCh = formatChannelsRef.current?.[channelIndex];
      if (fmtCh) {
        const cols = fmtCh.columns ?? formatColumns;
        const clipboard: Record<string, number>[] = [];
        for (let r = 0; r < fmtCh.patternLength; r++) {
          const entry: Record<string, number> = {};
          cols?.forEach(col => { entry[col.key] = fmtCh.rows[r]?.[col.key] ?? (col.emptyValue ?? 0); });
          clipboard.push(entry);
        }
        formatClipboardRef.current = clipboard;
        useUIStore.getState().setStatusMessage('CHANNEL COPIED');
      }
      return;
    }
    copyTrack(channelIndex);
  }, [copyTrack, isFormatMode, formatColumns]);

  const handleCutChannel = useCallback((channelIndex: number) => {
    if (isFormatMode) {
      handleCopyChannel(channelIndex);
      handleClearChannel(channelIndex);
      useUIStore.getState().setStatusMessage('CHANNEL CUT');
      return;
    }
    cutTrack(channelIndex);
  }, [cutTrack, isFormatMode, handleCopyChannel, handleClearChannel]);

  const handlePasteChannel = useCallback((channelIndex: number) => {
    const fmtChange = onFormatCellChangeRef.current;
    if (isFormatMode && fmtChange) {
      const clipboard = formatClipboardRef.current;
      const fmtCh = formatChannelsRef.current?.[channelIndex];
      if (!clipboard || clipboard.length === 0 || !fmtCh) return;
      pasteFormatRows(clipboard, fmtCh.columns ?? formatColumns, channelIndex, 0, fmtCh.patternLength, fmtChange);
      useUIStore.getState().setStatusMessage('CHANNEL PASTED');
      return;
    }
    pasteTrack(channelIndex);
  }, [pasteTrack, isFormatMode, formatColumns]);

  const handleTranspose = useCallback((channelIndex: number, semitones: number) => {
    const fmtCh = isFormatMode ? formatChannelsRef.current?.[channelIndex] : undefined;
    const fmtChange = onFormatCellChangeRef.current;
    if (isFormatMode && fmtCh && fmtChange) {
      const cols = fmtCh.columns ?? formatColumns;
      const noteCol = cols?.find(c => c.type === 'note');
      if (!noteCol) return;
      for (let row = 0; row < fmtCh.patternLength; row++) {
        const note = fmtCh.rows[row]?.[noteCol.key] ?? 0;
        if (note > 0 && note < 0xBD) {
          const newNote = Math.max(1, Math.min(0xBC, note + semitones));
          fmtChange(channelIndex, row, noteCol.key, newNote);
        }
      }
      useUIStore.getState().setStatusMessage(`TRANSPOSE ${semitones > 0 ? '+' : ''}${semitones}`);
      return;
    }
    if (!pattern) return;
    for (let row = 0; row < pattern.length; row++) {
      const patch = transposeCellPatch(pattern.channels[channelIndex], row, semitones);
      if (Object.keys(patch).length) setCell(channelIndex, row, patch);
    }
    useUIStore.getState().setStatusMessage(`TRANSPOSE ${semitones > 0 ? '+' : ''}${semitones}`);
  }, [pattern, setCell, isFormatMode, formatColumns]);

  const handleHumanize = useCallback((channelIndex: number) => {
    if (isFormatMode) {
      useUIStore.getState().setStatusMessage('HUMANIZE N/A');
      return;
    }
    if (!pattern) return;
    for (let row = 0; row < pattern.length; row++) {
      const cell = pattern.channels[channelIndex].rows[row];
      if (cell.volume !== null && cell.volume >= 0x10) {
        const variation = Math.floor(Math.random() * 8) - 4;
        const newVolume = Math.max(0x10, Math.min(0x50, cell.volume + variation));
        setCell(channelIndex, row, { ...cell, volume: newVolume });
      }
    }
    useUIStore.getState().setStatusMessage('HUMANIZED');
  }, [pattern, setCell, isFormatMode]);

  const handleInterpolate = useCallback((channelIndex: number) => {
    if (isFormatMode) {
      useUIStore.getState().setStatusMessage('INTERPOLATE N/A');
      return;
    }
    if (!pattern) return;
    const channel = pattern.channels[channelIndex];
    if (!channel) return;

    let firstRow = -1;
    let lastRow = -1;
    let firstVolume = 0;
    let lastVolume = 0;

    for (let row = 0; row < pattern.length; row++) {
      const cell = channel.rows[row];
      if (cell.volume !== null && cell.volume >= 0x10 && cell.volume <= 0x50) {
        if (firstRow === -1) {
          firstRow = row;
          firstVolume = cell.volume;
        }
        lastRow = row;
        lastVolume = cell.volume;
      }
    }

    if (firstRow === -1 || lastRow === -1 || lastRow - firstRow < 2) return;

    const rowCount = lastRow - firstRow;
    for (let row = firstRow + 1; row < lastRow; row++) {
      const t = (row - firstRow) / rowCount;
      const interpolatedVolume = Math.round(firstVolume + (lastVolume - firstVolume) * t);
      const cell = channel.rows[row];
      setCell(channelIndex, row, { ...cell, volume: interpolatedVolume });
    }
    useUIStore.getState().setStatusMessage('INTERPOLATED');
  }, [pattern, setCell, isFormatMode]);

  // B/D Animation handler wrappers - use full channel or selection range
  const getBDAnimationOptions = useCallback((channelIndex: number) => {
    const selection = selectionRef.current;
    const startRow = selection
      ? Math.min(selection.startRow, selection.endRow)
      : 0;
    const endRow = selection
      ? Math.max(selection.startRow, selection.endRow)
      : (pattern?.length ?? 64) - 1;
    return {
      patternIndex: currentPatternIndex,
      channelIndex,
      startRow,
      endRow,
    };
  }, [currentPatternIndex, pattern?.length]);

  const handleReverseVisual = useCallback((channelIndex: number) => {
    bdAnimations.applyReverseVisual(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handlePolyrhythm = useCallback((channelIndex: number) => {
    const opts = getBDAnimationOptions(channelIndex);
    bdAnimations.applyPolyrhythm(opts.patternIndex, [channelIndex], [3], opts.startRow, opts.endRow);
  }, [bdAnimations, getBDAnimationOptions]);

  const handleFibonacci = useCallback((channelIndex: number) => {
    bdAnimations.applyFibonacciSequence(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleEuclidean = useCallback((channelIndex: number) => {
    bdAnimations.applyEuclideanPattern(getBDAnimationOptions(channelIndex), 5, 8);
  }, [bdAnimations, getBDAnimationOptions]);

  const handlePingPong = useCallback((channelIndex: number) => {
    bdAnimations.applyPingPong(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleGlitch = useCallback((channelIndex: number) => {
    bdAnimations.applyGlitch(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleStrobe = useCallback((channelIndex: number) => {
    bdAnimations.applyStrobe(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleVisualEcho = useCallback((channelIndex: number) => {
    bdAnimations.applyVisualEcho(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleConverge = useCallback((channelIndex: number) => {
    bdAnimations.applyConverge(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleSpiral = useCallback((channelIndex: number) => {
    bdAnimations.applySpiral(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleBounce = useCallback((channelIndex: number) => {
    bdAnimations.applyBounce(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  const handleChaos = useCallback((channelIndex: number) => {
    bdAnimations.applyChaos(getBDAnimationOptions(channelIndex));
  }, [bdAnimations, getBDAnimationOptions]);

  // Handlers behind the shared channel menu items (dots button, header right-click, grid "Channel" submenu).
  const channelMenuHandlers: ChannelMenuHandlers = {
    isFormatMode,
    onFillPattern: handleFillPattern,
    onClearChannel: handleClearChannel,
    onCopyChannel: handleCopyChannel,
    onCutChannel: handleCutChannel,
    onPasteChannel: handlePasteChannel,
    onTranspose: handleTranspose,
    onHumanize: handleHumanize,
    onInterpolate: handleInterpolate,
    onAcidGenerator,
    onRandomize,
    onReverseVisual: handleReverseVisual,
    onPolyrhythm: handlePolyrhythm,
    onFibonacci: handleFibonacci,
    onEuclidean: handleEuclidean,
    onPingPong: handlePingPong,
    onGlitch: handleGlitch,
    onStrobe: handleStrobe,
    onVisualEcho: handleVisualEcho,
    onConverge: handleConverge,
    onSpiral: handleSpiral,
    onBounce: handleBounce,
    onChaos: handleChaos,
  };
  const [channelHeaderMenu, setChannelHeaderMenu] = useState<{ x: number; y: number; channelIndex: number } | null>(null);
  const openChannelHeaderMenu = (e: React.MouseEvent, channelIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setChannelHeaderMenu({ x: e.clientX, y: e.clientY, channelIndex });
  };

  // PERF: VU meter polling moved to ref-based update (no React re-renders)
  // The ChannelVUMeters component handles its own animation loop
  // Header VU indicators are updated via refs in the render loop
  useEffect(() => {
    if (pattern) {
      channelTriggersRef.current = pattern.channels.map(() => ({ level: 0, triggered: false }));
    }
  }, [pattern?.channels.length]);

  // ─── Worker bridge initialisation ──────────────────────────────────────────
  // Runs after the canvas mounts and when the visual background is switched. Transfers control to the worker,
  // sends the initial snapshot, then subscribes to stores to forward deltas.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!canDrawGridInWorker()) {
      console.warn('[PatternEditorCanvas] OffscreenCanvas worker skipped (iOS or unsupported)');
      // Clear a stale canvas from a previous run of this effect — and ONLY
      // that. This container is also React's: the visual background, the dub
      // lanes and one AutomationParameterPicker per channel are rendered into
      // it as children. Wiping every child took those with it, and the next
      // React unmount died with "NotFoundError: Failed to execute 'removeChild'
      // on 'Node': The node to be removed is not a child of this node" —
      // reported from an iPhone on 2026-09-22, because this branch is the one
      // iOS takes.
      container.querySelectorAll('canvas[data-imperative-canvas]').forEach((el) => el.remove());
      setWebglUnsupported(true);
      return;
    }

    // Create canvas imperatively — prevents StrictMode double-transferControlToOffscreen error
    let canvas = document.createElement('canvas');
    canvas.style.cssText = `display:block;width:${dimensions.width}px;height:${dimensions.height}px;`;
    // The worker sizes this canvas's box when it has drawn at the new size; the resize observer must not.
    canvas.dataset.sizedByWorker = '';
    canvas.oncontextmenu = (e) => e.preventDefault();
    // Marks this node as ours, not React's — see the cleanup above.
    canvas.dataset.imperativeCanvas = '';
    container.appendChild(canvas);
    canvasRef.current = canvas;

    // Worker start: failure only on a real signal (error event, messageerror,
    // 'error' reply). No clock while the module loads — under load (Vite cold
    // transform, busy machine) loading can take far longer than any fixed
    // window. The one clock arms on 'booting', for GL init. See trackerWatchdog.
    let startState: WorkerStartState = 'loading';
    let glInitTimeoutId: ReturnType<typeof setTimeout> | undefined;
    setWorkerStarting(true);
    // The app shows when the grid has drawn its first frame (revealGate.ts); any failure or unmount releases it too.
    let gridHeld = true;
    expectRevealPart('pattern-grid');
    const releaseGrid = () => { if (gridHeld) { gridHeld = false; reportRevealPart('pattern-grid'); } };
    const startEvent = (ev: WorkerStartEvent): WorkerStartState => {
      startState = nextWorkerStartState(startState, ev);
      if (startState !== 'loading' && startState !== 'booted') {
        clearTimeout(glInitTimeoutId);
        setWorkerStarting(false);
      }
      return startState;
    };

    const bridge = new TrackerOffscreenBridge(TrackerWorkerFactory, {
      onReady: () => {
        startEvent('ready');
        // Worker is ready — send layout so it can start rendering
        bridge.post(buildLayoutMsg());
        bridge.post({ type: 'previewCells', preview: useVoicePreviewStore.getState().preview });
        if (lanesSnapshotRef.current) bridge.post({ type: 'lanes', lanes: lanesSnapshotRef.current });
        // A worker started by the visual-background switch missed the messages sent before it.
        if (scrollLeftRef.current) bridge.post({ type: 'scroll', x: scrollLeftRef.current });
        if (useSongLoadStore.getState().depth > 0) bridge.post({ type: 'cover', covered: true });
      },
      onMessage: (msg) => {
        if (msg.type === 'drawn') {
          releaseGrid();
          // The store has the look of this frame already (it leads the worker): its chrome sets how dark a light grid fades.
          setDrawnGridBg({ grid: msg.bg, chrome: useThemeStore.getState().getCurrentTheme().colors.bg });
          // The box follows the bitmap, never ahead of it (see the 'drawn' reply).
          canvas.style.width = `${msg.w}px`;
          canvas.style.height = `${msg.h}px`;
        } else if (msg.type === 'booting') {
          // Worker module + its (heavy) render imports finished loading; only
          // GL/shader init remains, so a clock is meaningful from here on.
          if (startEvent('booting') === 'booted') {
            glInitTimeoutId = setTimeout(() => {
              if (startEvent('deadline') !== 'failed') return;
              reportSynthError(
                'Tracker Worker',
                'Pattern editor renderer stalled (worker loaded but GL init did not ' +
                `complete after ${GL_INIT_GRACE_MS / 1000} s). Try reloading the page.`,
                { errorType: 'init', debugData: { offscreenCanvasSupported: true, booting: true } },
              );
            }, GL_INIT_GRACE_MS);
          }
        } else if (msg.type === 'need-canvas') {
          canvas = canvasRef.current = swapWorkerCanvas(canvas, bridge);
        } else if (msg.type === 'webgl-unsupported') {
          releaseGrid();
          startEvent('ready');
          setWebglUnsupported(true);
        } else if (msg.type === 'error') {
          releaseGrid();
          startEvent('error');
          reportSynthError(
            'Tracker Worker',
            msg.message,
            { errorType: 'init' },
          );
        }
      },
      onError: (err) => {
        // Also fires when the worker script fetch or module load fails
        // (message is then empty).
        const loading = startState === 'loading';
        releaseGrid();
        startEvent('error');
        reportSynthError(
          'Tracker Worker',
          err.message || (loading
            ? 'Pattern editor worker failed to load. Try reloading the page.'
            : 'Pattern editor worker crashed unexpectedly.'),
          { errorType: loading ? 'init' : 'runtime', debugData: { filename: err.filename, lineno: err.lineno } },
        );
      },
      onMessageError: () => {
        releaseGrid();
        startEvent('error');
        reportSynthError(
          'Tracker Worker',
          'Pattern editor worker sent a message that could not be read. Try reloading the page.',
          { errorType: 'runtime' },
        );
      },
    });
    bridgeRef.current = bridge;

    // Defer canvas transfer + init to the next task — flex layout hasn't run
    // yet at mount time, so clientWidth/clientHeight are 0 if read
    // synchronously (the ResizeObserver corrects this anyway).
    // NOTE: requestAnimationFrame is NOT used here because it is paused
    // indefinitely in background tabs, so the init message would never be sent.
    // setTimeout(0) throttles to ~1 s in background tabs and fires immediately
    // when foregrounded.
    const initTimerId = setTimeout(() => {
      try {
      const dpr   = window.devicePixelRatio || 1;
      const w     = Math.max(1, container.clientWidth);
      const h     = Math.max(1, container.clientHeight);
      const cursorState = paneView(pane);

      // Transfer canvas — after this the main thread cannot draw to it
      const offscreen = canvas.transferControlToOffscreen();

      bridge.post(
        {
          type:               'init',
          canvas:             offscreen,
          dpr,
          width:              w,
          height:             h,
          referenceHeight:    h + (formatRowsArePositionsRef.current ? 0 : useUIStore.getState().dubDeckHeight),
          theme:              snapshotTheme(),
          uiState:            snapshotUI(),
          patterns:           isFormatMode ? snapshotFormatPatterns() : snapshotPatterns(),
          currentPatternIndex: isFormatMode ? 0 : cursorState.patternIndex,
          cursor: isFormatMode ? {
            rowIndex: 0, channelIndex: 0, columnType: '0', digitIndex: 0, noteColumnIndex: 0,
          } : {
            rowIndex:    cursorState.cursor.rowIndex,
            channelIndex: cursorState.cursor.channelIndex,
            columnType:  cursorState.cursor.columnType,
            digitIndex:  cursorState.cursor.digitIndex,
            noteColumnIndex: cursorState.cursor.noteColumnIndex ?? 0,
          },
          selection: isFormatMode ? (formatSelection ? {
            startChannel: formatCursor.channelIndex,
            endChannel:   formatCursor.channelIndex,
            startRow:     formatSelection.startRow,
            endRow:       formatSelection.endRow,
          } : null) : (cursorState.selection ? {
            startChannel: cursorState.selection.startChannel,
            endChannel:   cursorState.selection.endChannel,
            startRow:     cursorState.selection.startRow,
            endRow:       cursorState.selection.endRow,
            columnTypes:  cursorState.selection.columnTypes,
          } : null),
          channelLayout: snapshotLayoutRef.current(),
          scale: fitScaleRef.current,
          reducedMotion: typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        },
        [offscreen],
      );

      } catch (initErr) {
        startEvent('error');
        reportSynthError(
          'Tracker Worker',
          `Worker init failed: ${(initErr as Error)?.message ?? String(initErr)}`,
          { errorType: 'init' },
        );
      }
    }, 0);

    // Subscribe to tracker store — post pattern/ui deltas
    // A pane's pattern, cursor and selection come from three stores, so its changes are measured against what
    // the worker was last given.
    let fedView = paneView(pane);
    let fedPatterns = useTrackerStore.getState().patterns;
    const feedPane = () => {
      const b = bridgeRef.current;
      if (!b) return;
      const view = paneView(pane);
      const { patterns } = useTrackerStore.getState();
      const before = { patterns: fedPatterns, currentPatternIndex: fedView.patternIndex };
      const viewBefore = fedView;
      fedView = view;
      fedPatterns = patterns;
      if (feedWorkerFromTracker({ patterns, currentPatternIndex: view.patternIndex }, before, (m) => b.post(m), snapshotPatterns)) {
        layoutOwedRef.current = true;
      }
      postCursor(view, viewBefore);
    };
    const unsubPane = pane === undefined ? undefined : useSplitPatternStore.subscribe(feedPane);

    const unsubTracker = useTrackerStore.subscribe((s, prev) => {
      if (isFormatModeRef.current) return;
      const b = bridgeRef.current;
      if (!b) return;
      // New patterns with another layout (a song with a different channel
      // count): the worker keeps the old picture until the layout effect below
      // has posted the matching channel layout.
      if (pane !== undefined) feedPane();
      else if (feedWorkerFromTracker(s, prev, (m) => b.post(m), snapshotPatterns)) {
        layoutOwedRef.current = true;
      }
      // Part tints ride the layout's uiState: re-post when the song they come from changes.
      if (useDubStore.getState().autoDubEnabled && useSettingsStore.getState().showPartColors && (s.patterns !== prev.patterns || s.patternOrder !== prev.patternOrder)) {
        requestLayoutPost();
      }
    });

    const unsubDub = useDubStore.subscribe((s, prev) => {
      if (s.autoDubEnabled !== prev.autoDubEnabled) requestLayoutPost();
    });
    // The rows after a pattern break are dimmed by the song's own effect numbers (flowFormatId in the uiState).
    const unsubFlow = useFormatStore.subscribe((s, prev) => {
      if (s.uadePatternLayout?.formatId !== prev.uadePatternLayout?.formatId) requestLayoutPost();
    });
    const unsubInstruments = useInstrumentStore.subscribe((s, prev) => {
      if (s.instruments !== prev.instruments && useDubStore.getState().autoDubEnabled && useSettingsStore.getState().showPartColors) requestLayoutPost();
    });

    const unsubEditor = useEditorStore.subscribe((s, prev) => {
      if (isFormatModeRef.current) return;
      const b = bridgeRef.current;
      if (!b) return;
      if (s.columnVisibility !== prev.columnVisibility || s.recordMode !== prev.recordMode || s.bookmarks !== prev.bookmarks) {
        requestLayoutPost();
      }
    });

    // Subscribe to cursor store — post cursor/selection deltas
    type CursorView = Pick<ReturnType<typeof paneView>, 'cursor' | 'selection'>;
    const postCursor = (s: CursorView, prev: CursorView) => {
      const b = bridgeRef.current;
      if (!b) return;
      // Send cursor updates — during playback only channel/column changes matter
      // (row follows playback), but we still need to tell the worker
      if (s.cursor !== prev.cursor) {
        b.post({ type: 'cursor', cursor: {
          rowIndex:    s.cursor.rowIndex,
          channelIndex: s.cursor.channelIndex,
          columnType:  s.cursor.columnType,
          digitIndex:  s.cursor.digitIndex,
        }, referenceH: Math.max(1, gridReferenceHeight()) });
      }
      if (s.selection !== prev.selection) {
        b.post({ type: 'selection', selection: s.selection ? {
          startChannel: s.selection.startChannel,
          endChannel:   s.selection.endChannel,
          startRow:     s.selection.startRow,
          endRow:       s.selection.endRow,
          columnTypes:  s.selection.columnTypes,
        } : null });
      }
    };
    const unsubCursor = useCursorStore.subscribe((s, prev) => {
      if (isFormatModeRef.current) return;
      if (pane !== undefined) feedPane();
      else postCursor(s, prev);
    });

    // Subscribe to UI store
    // Format mode needs these too: the worker divides the row height by the scale it is told, so a
    // zoom change must re-send the row height (PATTERN-MATRIX-ZOOM). snapshotUI reads no pattern data.
    const unsubUI = useUIStore.subscribe((s, prev) => {
      if (s.useHexNumbers !== prev.useHexNumbers || s.blankEmptyCells !== prev.blankEmptyCells
          || s.trackerZoom !== prev.trackerZoom || s.rowHighlightInterval !== prev.rowHighlightInterval
          || s.showBeatLabels !== prev.showBeatLabels
          || s.centraliseCursor !== prev.centraliseCursor || s.showCurrentRowHighlight !== prev.showCurrentRowHighlight
          || s.showAutomationLanes !== prev.showAutomationLanes || s.showMacroLanes !== prev.showMacroLanes) {
        requestLayoutPost();
      }
    });

    // A free cursor hands the edit row back to the centre while something plays, and takes it again after.
    const repostAnchor = () => { if (!useUIStore.getState().centraliseCursor) requestLayoutPost(); };
    const unsubPlaying = useTransportStore.subscribe((s, prev) => { if (s.isPlaying !== prev.isPlaying) repostAnchor(); });
    const unsubWasmPlaying = useWasmPositionStore.subscribe((s, prev) => { if (s.active !== prev.active) repostAnchor(); });

    // Subscribe to settings store
    const unsubSettings = useSettingsStore.subscribe((s, prev) => {
      if (s.trackerVisualBg !== prev.trackerVisualBg || s.showGhostPatterns !== prev.showGhostPatterns || s.showPartColors !== prev.showPartColors) {
        requestLayoutPost();
      }
    });

    return () => {
      releaseGrid();
      clearTimeout(initTimerId);
      clearTimeout(glInitTimeoutId);
      setWorkerStarting(false);
      unsubTracker();
      unsubPane?.();
      unsubDub();
      unsubFlow();
      unsubInstruments();
      unsubEditor();
      unsubCursor();
      unsubUI();
      unsubPlaying();
      unsubWasmPlaying();
      unsubSettings();
      bridge.dispose();
      bridgeRef.current = null;
      if (canvasRef.current && containerRef.current?.contains(canvas)) {
        canvas.remove();
      }
      canvasRef.current = null;
    };
  // A canvas is opaque or translucent for life, so the visual background needs a new one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackerVisualBg]);

  // ─── iOS/Canvas2D main-thread renderer ────────────────────────────────────
  // When WebGL2+OffscreenCanvas worker is unavailable, create a Canvas2D renderer
  // directly on the main thread. Reads stores in a RAF loop (same data as worker).
  useEffect(() => {
    if (!webglUnsupported) return;
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;position:relative;z-index:0;';
    canvas.oncontextmenu = (e) => e.preventDefault();
    // Marks this node as ours, not React's — see the cleanup above.
    canvas.dataset.imperativeCanvas = '';
    container.appendChild(canvas);
    canvasRef.current = canvas;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    const renderer = new TrackerCanvas2DRenderer(canvas, true /* mobile */);
    renderer.resize(w, h, dpr);
    mainThreadRendererRef.current = renderer;

    // Resize observer
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        const rw = Math.max(1, Math.round(cr.width));
        const rh = Math.max(1, Math.round(cr.height));
        const rdpr = window.devicePixelRatio || 1;
        canvas.style.width = `${rw}px`;
        canvas.style.height = `${rh}px`;
        renderer.resize(rw, rh, rdpr);
        setDimensions({ width: rw, height: rh });
      }
    });
    ro.observe(container);

    // Throttle to ~30fps for battery on iOS
    const MIN_FRAME_MS = 33;
    let lastFrame = 0;

    // ── Dirty-flag state — skip rendering when nothing changed ─────
    let prevFlowFormatId: string | undefined;
    let prevPatternsRef: unknown = null;   // tracker store .patterns identity
    let prevPatIdx = -1;
    let prevCursorRef: unknown = null;     // cursor store .cursor identity
    let prevSelectionRef: unknown = null;  // cursor store .selection identity
    let prevPlayRow = -1;
    let prevPlaying = false;
    let prevThemeId: unknown = null;       // theme store identity
    let prevFormatChannels: unknown = null;
    let prevFormatCursorRow = -1;          // format mode cursor row
    let prevFormatCursorCh = -1;           // format mode cursor channel
    let cachedPatterns: PatternSnapshot[] = [];
    // Per-pattern snapshot cache — only re-snapshot patterns whose identity changed
    const patternSnapshotCache = new Map<unknown, PatternSnapshot>();
    let cachedTheme: ThemeSnapshot | null = null;
    let cachedUI: UIStateSnapshot | null = null;
    let prevUIHex: unknown = null;
    let prevUIZoom: unknown = null;
    let prevUIFit: unknown = null;
    let prevRecordMode: unknown = null;
    let prevCentralise: unknown = null;
    let prevRowBar: unknown = null;
    let prevDragOver: TrackerRenderInput['dragOver'] = null;
    let prevTintSource: readonly unknown[] = [];
    let needsRender = true; // Force first frame

    const tick = (now: number) => {
      // Perf: no editor rendering while the tab is hidden; loop stays armed.
      if (document.hidden) {
        mainThreadRafRef.current = requestAnimationFrame(tick);
        return;
      }
      if (now - lastFrame < MIN_FRAME_MS) {
        mainThreadRafRef.current = requestAnimationFrame(tick);
        return;
      }
      lastFrame = now;

      // ── Read playback state ────────────────────────────────────────
      let playRow = 0;
      let smoothOffset = 0;
      let rowProgress = 0;
      let playPatIdx = 0;
      let isPlaying = false;
      let channelRows: number[] | undefined;

      if (isFormatModeRef.current) {
        const fps = getFormatPlaybackState();
        // Respect the formatIsPlaying prop — the track table matrix passes false
        // to prevent it from scrolling when FormatPlaybackState is globally active.
        const positions = formatRowsArePositionsRef.current;
        const view = resolveFormatViewRow({
          rowsArePositions: positions, hostPlaying: formatIsPlayingRef.current, hostRow: formatCurrentRowRef.current,
          clockPlaying: fps.isPlaying, clockRow: fps.row, cursorRow: formatCursorRef.current.rowIndex,
          followPlayback: useEditorStore.getState().followPlayback,
          scratchRowOffset: getTrackerScratchController().getScratchRowOffset(),
          rowCount: formatPatternSnapshotRef.current[0]?.length,
        });
        if (view.scratchFraction !== null) {
          smoothOffset = view.scratchFraction * rowHeightRef.current;
        }
        const fpsActive = view.rideClock;
        isPlaying = positions ? formatIsPlayingRef.current : fpsActive;
        playRow = view.row;
        if (fpsActive && fps.rowDuration > 0) {
          const clock = getClockPosition(performance.now());
          if (getEffectiveSmoothScrolling()) {
            playRow = clock.row;
            smoothOffset = clock.progress * rowHeightRef.current;
          }
        }
      } else {
        const ts = useTransportStore.getState();
        const wasmPos = useWasmPositionStore.getState();
        if (!wasmPos.active) wasmPatternRef.current = null;
        isPlaying = ts.isPlaying || wasmPos.active;
        if (isPlaying) {
          const scratch = getTrackerScratchController();
          if (scratch.isActive) {
            const ss = scratch.getScratchDisplayState(rowHeightRef.current);
            if (ss) { playRow = ss.row; playPatIdx = ss.pattern; smoothOffset = ss.smoothOffset; }
          } else if (wasmPos.active) {
            // The engine's own position, as the worker path reads it: the replayer has none for these songs.
            const now = performance.now();
            channelRows = wasmChannelRows(wasmPos, !!useFormatStore.getState().tfmxNative, getEffectiveSmoothScrolling(), now, wasmChannelRowsClockRef.current);
            const at = wasmGridPosition(wasmPos, channelRows, now, wasmRowClockRef.current, {
              patternOrder: useTrackerStore.getState().patternOrder, held: wasmPatternRef.current, rowsOf: patternRows,
              fallback: pane === undefined ? paneView(pane).patternIndex : useSplitPatternStore.getState().playingPattern ?? paneView(pane).patternIndex,
            });
            playRow = at.row;
            playPatIdx = at.resolved.pattern;
            rowProgress = at.rowProgress;
            if (getEffectiveSmoothScrolling()) smoothOffset = at.scroll * rowHeightRef.current;
            wasmPatternRef.current = at.resolved.held;
          } else {
            const replayer = getTrackerReplayer();
            const audioTime = displayRingTime(Tone.getContext().rawContext as AudioContext);
            const audioState = replayer.getStateAtTime(audioTime);
            if (audioState) {
              playRow = audioState.row;
              playPatIdx = audioState.pattern;
              if (audioState.duration > 0) {
                rowProgress = Math.min(Math.max((audioTime - audioState.time) / audioState.duration, 0), 1);
                if (getEffectiveSmoothScrolling()) smoothOffset = rowProgress * rowHeightRef.current;
              }
            } else {
              playRow = ts.currentRow;
            }
          }
        }
      }

      // ── Dirty checks — detect if anything changed since last frame ─
      const trackerState = useTrackerStore.getState();
      const cs = paneView(pane);
      if (pane !== undefined && isPlaying && !isFormatModeRef.current && !playheadInPane(pane)) {
        isPlaying = false; playRow = 0; playPatIdx = 0; smoothOffset = 0; rowProgress = 0; channelRows = undefined;
      }
      const themeStore = useThemeStore.getState();
      const uiStore = useUIStore.getState();
      const editorState = useEditorStore.getState();

      // Auto Dub part tints are part of the ui snapshot: the same inputs re-post it on the worker path.
      const tintSource = useDubStore.getState().autoDubEnabled && useSettingsStore.getState().showPartColors
        ? [trackerState.patterns, trackerState.patternOrder, useInstrumentStore.getState().instruments] : [];
      if (tintSource.length !== prevTintSource.length || tintSource.some((v, i) => v !== prevTintSource[i])) {
        cachedUI = null; needsRender = true;
      }
      prevTintSource = tintSource;
      if (dragOverRef.current !== prevDragOver) { prevDragOver = dragOverRef.current; needsRender = true; }

      if (trackerState.patterns !== prevPatternsRef ||
          cs.patternIndex !== prevPatIdx ||
          formatChannelsRef.current !== prevFormatChannels) {
        prevPatternsRef = trackerState.patterns;
        prevPatIdx = cs.patternIndex;
        prevFormatChannels = formatChannelsRef.current;
        // Re-snapshot patterns — use per-pattern identity cache to avoid
        // re-copying unchanged patterns (biggest perf win for large songs)
        if (isFormatModeRef.current && formatPatternSnapshotRef.current.length > 0) {
          cachedPatterns = formatPatternSnapshotRef.current;
        } else {
          cachedPatterns = trackerState.patterns.map((p) => {
            const cached = patternSnapshotCache.get(p);
            if (cached) return cached;
            const snap: PatternSnapshot = {
              id: p.id,
              length: p.length,
              rowNumbers: sunVoxRowNumbers(p),
              channels: p.channels.map((ch): ChannelSnapshot => ({
                id: ch.id, name: ch.name, color: ch.color ?? undefined,
                muted: ch.muted, solo: ch.solo, collapsed: ch.collapsed,
                ownRows: ch.ownRows,
                patternEdges: sunVoxPatternEdges(ch.channelMeta?.sunvoxSource, p.length),
          rowTops: ch.rowTops, rowLanes: ch.rowLanes, textLanes: ch.textLanes, laneEffectCols: ch.laneEffectCols,
                effectCols: formatEffectColumns(gridEffectColumns(ch.channelMeta), activeSongCapabilities().ui),
                effectNotation: ch.channelMeta?.effectNotation,
                effectTexts: namedEffectTexts(ch),
                noteCols: ch.channelMeta?.noteCols,
                noteColDelay: ch.channelMeta?.noteColDelay,
                volumeHex: ch.channelMeta?.volumeHex,
                instrumentDigits: ch.channelMeta?.instrumentDigits,
                rows: ch.rows.map((cell): CellSnapshot => ({
                  note: cell.note ?? 0, instrument: cell.instrument ?? 0,
                  volume: cell.volume ?? 0, effTyp: cell.effTyp ?? 0, eff: cell.eff ?? 0,
                  effTyp2: cell.effTyp2 ?? 0, eff2: cell.eff2 ?? 0,
                  effTyp3: cell.effTyp3, eff3: cell.eff3,
                  effTyp4: cell.effTyp4, eff4: cell.eff4,
                  effTyp5: cell.effTyp5, eff5: cell.eff5,
                  effTyp6: cell.effTyp6, eff6: cell.eff6, effTyp7: cell.effTyp7, eff7: cell.eff7, effTyp8: cell.effTyp8, eff8: cell.eff8,
                  extraNotes: cell.extraNotes,
                  flag1: cell.flag1, flag2: cell.flag2, flag3: cell.flag3, flag4: cell.flag4, probability: cell.probability, ornament: cell.ornament,
                  mixPan: cell.mixPan, sendA: cell.sendA, sendB: cell.sendB,
                })),
              })),
            };
            patternSnapshotCache.set(p, snap);
            return snap;
          });
          // Evict stale entries from cache
          const livePatterns = new Set(trackerState.patterns);
          for (const key of patternSnapshotCache.keys()) {
            if (!livePatterns.has(key as typeof trackerState.patterns[0])) {
              patternSnapshotCache.delete(key);
            }
          }
        }
        needsRender = true;
      }

      if (cs.cursor !== prevCursorRef) { prevCursorRef = cs.cursor; needsRender = true; }
      if (cs.selection !== prevSelectionRef) { prevSelectionRef = cs.selection; needsRender = true; }
      // Format mode cursor changed (arrow key navigation when not playing)
      if (isFormatModeRef.current) {
        const fc = formatCursorRef.current;
        if (fc.rowIndex !== prevFormatCursorRow || fc.channelIndex !== prevFormatCursorCh) {
          prevFormatCursorRow = fc.rowIndex;
          prevFormatCursorCh = fc.channelIndex;
          needsRender = true;
        }
      }
      if (playRow !== prevPlayRow || isPlaying !== prevPlaying) {
        prevPlayRow = playRow; prevPlaying = isPlaying; needsRender = true;
      }
      if (themeStore !== prevThemeId) { prevThemeId = themeStore; cachedTheme = null; cachedUI = null; needsRender = true; }
      if (uiStore.useHexNumbers !== prevUIHex || uiStore.trackerZoom !== prevUIZoom || uiStore.trackerScale !== prevUIFit) {
        prevUIHex = uiStore.useHexNumbers; prevUIZoom = uiStore.trackerZoom; prevUIFit = uiStore.trackerScale;
        cachedUI = null; needsRender = true;
      }
      if (uiStore.centraliseCursor !== prevCentralise || uiStore.showCurrentRowHighlight !== prevRowBar) {
        prevCentralise = uiStore.centraliseCursor; prevRowBar = uiStore.showCurrentRowHighlight;
        cachedUI = null; needsRender = true;
      }
      const flowFormatId = useFormatStore.getState().uadePatternLayout?.formatId;
      if (flowFormatId !== prevFlowFormatId) { prevFlowFormatId = flowFormatId; cachedUI = null; needsRender = true; }
      if (editorState.recordMode !== prevRecordMode) {
        prevRecordMode = editorState.recordMode; cachedUI = null; needsRender = true;
      }

      // During playback, always render for smooth scrolling
      if (isPlaying) needsRender = true;

      if (!needsRender) {
        mainThreadRafRef.current = requestAnimationFrame(tick);
        return;
      }
      needsRender = false;

      // ── Read cursor/selection ──────────────────────────────────────
      const cursor = isFormatModeRef.current
        ? formatCursorSnapshot()
        : { rowIndex: cs.cursor.rowIndex, channelIndex: cs.cursor.channelIndex,
            columnType: cs.cursor.columnType, digitIndex: cs.cursor.digitIndex,
            noteColumnIndex: cs.cursor.noteColumnIndex ?? 0 };

      const patIdx = isFormatModeRef.current ? 0 : cs.patternIndex;

      // Cache theme/ui snapshots
      if (!cachedTheme) cachedTheme = snapshotTheme();
      if (!cachedUI) cachedUI = snapshotUI();

      // ── Render ─────────────────────────────────────────────────────
      renderer.setReferenceHeight(gridReferenceHeight());
      renderer.render({
        patterns: cachedPatterns,
        currentPatternIndex: patIdx,
        scrollX: 0,
        cursor,
        selection: cs.selection ? {
          startChannel: cs.selection.startChannel, endChannel: cs.selection.endChannel,
          startRow: cs.selection.startRow, endRow: cs.selection.endRow,
          columnTypes: cs.selection.columnTypes,
        } : null,
        playback: { row: playRow, smoothOffset, patternIndex: playPatIdx, isPlaying, channelRows },
        theme: cachedTheme,
        ui: cachedUI,
        layout: { offsets: channelOffsetsRef.current, widths: channelWidthsRef.current, totalWidth: totalChannelsWidth, effectCols: snapshotLayoutRef.current().effectCols },
        dragOver: dragOverRef.current,
        preview: useVoicePreviewStore.getState().preview,
        lanes: lanesSnapshotRef.current,
      });

      mainThreadRafRef.current = requestAnimationFrame(tick);
    };

    mainThreadRafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(mainThreadRafRef.current);
      ro.disconnect();
      renderer.dispose();
      mainThreadRendererRef.current = null;
      if (canvasRef.current && container.contains(canvas)) {
        canvas.remove();
      }
      canvasRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webglUnsupported]);

  // Native contextmenu listener — reliably prevents browser native menu on all elements
  // including imperatively-created canvas elements that React synthetic events may miss
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handler = (e: Event) => { e.preventDefault(); };
    container.addEventListener('contextmenu', handler, true);
    return () => container.removeEventListener('contextmenu', handler, true);
  }, []);

  // Every non-layout input of the layout message, folded into one dependency.
  const layoutKey = `${dimensions.width}x${dimensions.height}+${deckOffset}@${fitScale}#${layoutTick}/${roleColors?.join() ?? ''}`;
  const postedLayoutKeyRef = useRef('');

  // Forward layout changes to worker when channel widths/offsets change
  // A layout effect, so it runs in the commit that renders the new song's
  // headers, before the browser paints either. When the new patterns were posted
  // with awaitLayout, the scroll is also settled here (a song narrower than the
  // old scroll position would otherwise show blank space until a later render
  // clamped it), and the layout is posted even if it came out identical.
  useLayoutEffect(() => {
    const bridge = bridgeRef.current;
    const owed = layoutOwedRef.current;
    layoutOwedRef.current = false;
    if (owed) {
      const container = containerRef.current;
      const maxScroll = container ? Math.max(0, lnwCanvasPx + totalChannelsWidth + addChannelPx - container.clientWidth) : 0;
      const next = Math.min(scrollLeftRef.current, maxScroll);
      if (next !== scrollLeftRef.current) {
        scrollLeftRef.current = next;
        layoutOut.scrollLeft = next; notifyChannelLayout();
        bridge?.post({ type: 'scroll', x: next });
        setScrollLeft(next);
        if (headerScrollRef.current) headerScrollRef.current.scrollLeft = next;
        if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = next;
      }
    }
    if (owed || postedLayoutFnRef.current !== snapshotLayout || postedLayoutKeyRef.current !== layoutKey) {
      postedLayoutFnRef.current = snapshotLayout;
      postedLayoutKeyRef.current = layoutKey;
      bridge?.post(buildLayoutMsg());
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotLayout, pattern, layoutKey]);

  // The song-load panel covers the editor while the load depth is above 0: the
  // worker holds a channel-count fade at 0 until it lifts (layoutTween.setCovered).
  useEffect(() => {
    const send = (depth: number) => bridgeRef.current?.post({ type: 'cover', covered: depth > 0 });
    send(useSongLoadStore.getState().depth);
    return useSongLoadStore.subscribe((s, prev) => { if ((s.depth > 0) !== (prev.depth > 0)) send(s.depth); });
  }, []);

  // Format mode: re-sync columns/channels/layout when props change
  useEffect(() => {
    if (!isFormatMode) return;
    const bridge = bridgeRef.current;
    if (!bridge) return;
    bridge.post({
      type: 'patterns',
      patterns: snapshotFormatPatterns(),
      currentPatternIndex: 0,
    });
    bridge.post(buildLayoutMsg());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormatMode, formatColumns, formatChannels]);

  // Format mode: sync cursor to worker
  useEffect(() => {
    if (!isFormatMode) return;
    bridgeRef.current?.post({
      type: 'cursor',
      cursor: formatCursorSnapshot(),
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormatMode, formatCursor, formatChannels]);

  // Format mode: sync selection to worker
  useEffect(() => {
    if (!isFormatMode) return;
    bridgeRef.current?.post({
      type: 'selection',
      selection: formatSelection ? {
        startChannel: formatCursor.channelIndex,
        endChannel:   formatCursor.channelIndex,
        startRow:     formatSelection.startRow,
        endRow:       formatSelection.endRow,
        columnTypes:  undefined,
      } : null,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFormatMode, formatSelection, formatCursor.channelIndex]);


  // ─── Thin overlay RAF (updates macroOverlayRef + posts playback state) ─────
  // This runs on the main thread to update overlay DOM positions (macroLanes)
  // synchronously with audio. The worker computes its own smooth scrolling.
  useEffect(() => {
    let rafId: number;
    // PERF: Dedup playback messages — only post row/pattern when they change
    let prevRow = -1;
    let prevPattern = -1;
    let prevPlaying = false;
    // Stopped, the overlays move only when the cursor, the layout, the
    // transport or the view changes: the loop sleeps until one does, instead
    // of waking the page every frame to rewrite the same pixels.
    let asleep = false;
    const wake = () => {
      if (!asleep) return;
      asleep = false;
      rafId = requestAnimationFrame(tick);
    };
    wakeEditorLoopRef.current = wake;
    const unsubWake = [
      useTransportStore.subscribe(wake),
      useWasmPositionStore.subscribe(wake),
      useCursorStore.subscribe(wake),
      useSplitPatternStore.subscribe(wake),
      useUIStore.subscribe(wake),
      subscribeChannelLayout(wake),
    ];

    const tick = () => {
      // Perf: no worker feeding while the tab is hidden; loop stays armed.
      if (document.hidden) { rafId = requestAnimationFrame(tick); return; }
      // FORMAT MODE: use format engine's playback state (skip all tracker store reads)
      if (isFormatModeRef.current) {
        const bridge = bridgeRef.current;

        if (bridge) {
          // FIX: If formatChannels changed since last send, post 'patterns' FIRST so
          // the worker always has correct data before receiving the new playback row.
          // (useEffect posts 'patterns' after paint; RAF fires before paint — wrong order.)
          // Use refs (not closure values) so we always compare against the current render.
          const currentChannels = formatChannelsRef.current;
          if (currentChannels !== formatChannelsSentRef.current) {
            formatChannelsSentRef.current = currentChannels;
            bridge.post({
              type: 'patterns',
              patterns: formatPatternSnapshotRef.current,
              currentPatternIndex: 0,
            });
            bridge.post(buildLayoutMsg());
            // Force a playback send on channel change to update worker position
            prevRow = -1;
          }

          // Row comes from playback state when playing, or internal cursor when stopped.
          // During playback, a free-running clock in FormatPlaybackState drives
          // BOTH the row number and smooth offset at a perfectly constant rate.
          // This eliminates poll-jitter (the clock advances at exactly rowDuration
          // ms per row regardless of when the engine poll detects the change).
          const fps = getFormatPlaybackState();
          const newPlaying = formatIsPlayingRef.current;
          // Which row the view shows is the classic editor's rule (resolveScrollRow): the play head only while playing AND
          // following, otherwise the edit cursor - so stopped, or with follow off, the view sits on the cursor. A position
          // matrix's play head is the playing POSITION, never the pattern-row clock (resolveFormatViewRow).
          const followPlayback = useEditorStore.getState().followPlayback;
          const viewFollows = newPlaying && followPlayback;
          const view = resolveFormatViewRow({
            rowsArePositions: formatRowsArePositionsRef.current, hostPlaying: newPlaying, hostRow: formatCurrentRowRef.current,
            clockPlaying: fps.isPlaying, clockRow: fps.row, cursorRow: formatCursorRef.current.rowIndex, followPlayback,
            scratchRowOffset: getTrackerScratchController().getScratchRowOffset(),
            rowCount: formatPatternSnapshotRef.current[0]?.length,
          });
          const fpsSmooth = view.rideClock;
          let newRow = view.row;
          let smoothOffset = view.scratchFraction !== null ? view.scratchFraction * rowHeightRef.current : 0;

          if (viewFollows && fpsSmooth && fps.rowDuration > 0) {
            const clock = getClockPosition(performance.now());
            if (getEffectiveSmoothScrolling()) {
              // Smooth scrolling: clock provides constant-rate row + sub-pixel offset
              newRow = clock.row;
              smoothOffset = clock.progress * rowHeightRef.current;
            }
            // Stepped scrolling (default): fps.row from audio callback is used
            // directly — steps at audio-clock rate, same as GT Ultra
          } else if (viewFollows && !formatRowsArePositionsRef.current && view.scratchFraction === null) {
            // Host passes whole engine rows with no FormatPlaybackState clock (MusicLine per-channel rows): measure this
            // column's own row length so it glides like the classic editor instead of stepping one row at a time.
            const ahead = rowAhead(newRow, hostRowClockRef.current.update(newRow, performance.now()), formatPatternSnapshotRef.current[0]?.length ?? 0);
            if (getEffectiveSmoothScrolling()) { newRow = ahead.row; smoothOffset = ahead.progress * rowHeightRef.current; }
          }

          // Send EVERY frame during playback for smooth scrolling; dedup when stopped
          const shouldSend = newPlaying ||
            newRow !== prevRow || newPlaying !== prevPlaying;
          if (shouldSend) {
            prevRow     = newRow;
            prevPlaying = newPlaying;
            bridge.post({
              type: 'playback',
              row: newRow,
              smoothOffset,
              patternIndex: 0,
              isPlaying: newPlaying,
            });
            // When not playing (includes stop transition), sync cursor position
            // so arrow key navigation scrolls the view. Worker renderers use
            // cursor.rowIndex when !isPlaying, but format mode skips the normal
            // cursor→worker subscription, so we push it here.
            // (the cursor the worker draws is the shared cursor, never the play head's row)
            // A following position matrix draws its cursor on the playing position: the shared cursor row is
            // the PATTERN row while follow-playback runs.
            bridge.post({ type: 'cursor', cursor: formatCursorSnapshot(formatRowsArePositionsRef.current && viewFollows ? newRow : undefined) });
          }
        }

        rafId = requestAnimationFrame(tick);
        return;
      }

      const transportState = useTransportStore.getState();
      const isPlaying      = transportState.isPlaying;

      // PERF: When idle, still update overlay positions for cursor movement
      // but skip expensive playback state reads.
      // Also check wasmPos.active — WASM engines (JamCracker etc.) don't set
      // transportStore.isPlaying (doing so causes infinite engine respawn),
      // so we must fall through to the main playback path when they're active.
      // wasmPos.active means a WASM engine is reporting position — allow scroll.
      // (Format-mode canvases never get here: their branch above returns. A
      // position matrix's scroll is decided there, by resolveFormatViewRow.)
      const wasmPosEarly = useWasmPositionStore.getState();
      const wasmNeedsUpdate = wasmPosEarly.active;
      if (!isPlaying && !prevPlaying && !wasmNeedsUpdate) {
        const cursorRow = paneView(pane).cursor.rowIndex;
        const h = dimensions.height;
        const rh = rowHeightRef.current;
        const centerLineTop = editRowTop(h, rh, gridReferenceHeight());
        const overlayTop = centerLineTop - cursorRow * rh;
        // Keep the value React renders from in step with what we write here,
        // so a re-render lands on the same pixel instead of snapping back.
        overlayTopRef.current = overlayTop;
        writeFocusRows(focusLanesRef.current, overlayTop, centerLineTop);
        if (macroOverlayRef.current) {
          macroOverlayRef.current.style.top = `${overlayTop}px`;
        }
        if (automationOverlayRef.current) {
          automationOverlayRef.current.style.top = `${overlayTop}px`;
          // Live clipPath update — see playback branch for rationale
          const offsets = channelOffsetsRef.current;
          const widths = channelWidthsRef.current;
          if (offsets.length > 0 && widths.length > 0) {
            // The global lane sits left of channel 0; clipping at channel 0 hid it.
            const leftClip = (offsets[0] ?? lnwPxRef.current) - globalLanePxRef.current;
            const lastIdx = offsets.length - 1;
            const rightEdge = (offsets[lastIdx] ?? 0) + (widths[lastIdx] ?? 0) + LANE_OPEN_W; // the last channel's open lane lies over its right edge
            const rightClip = Math.max(0, dimensions.width - rightEdge);
            automationOverlayRef.current.style.clipPath = `inset(0px ${rightClip}px 0px ${leftClip}px)`;
          }
        }
        asleep = true;
        return;
      }

      const trackerState   = useTrackerStore.getState();
      const view = paneView(pane);
      let currentRow   = view.cursor.rowIndex;
      let activePatternIdx = view.patternIndex;
      // An engine that reports a row without a pattern is in the pattern playback last reached.
      const unnamedPattern = pane === undefined ? view.patternIndex
        : useSplitPatternStore.getState().playingPattern ?? view.patternIndex;
      let smoothOffset = 0;
      let rowProgress = 0;
      let songPosition: number | undefined;

      // WASM engine position — check FIRST (bypasses replayer which returns stale state)
      const wasmPos = wasmPosEarly;
      // The held pattern belongs to one run of one engine. Forget it the
      // moment that engine stops driving, or a stopped song would keep
      // showing the last pattern it happened to reach.
      if (!wasmPos.active) wasmPatternRef.current = null;
      // A scratch pauses the WASM engines, so their position freezes; the
      // scratch clock is the play head while it runs, whatever engine plays.
      const channelRows = wasmChannelRows(wasmPos, !!useFormatStore.getState().tfmxNative, getEffectiveSmoothScrolling(), performance.now(), wasmChannelRowsClockRef.current);
      const scratch = getTrackerScratchController();
      const scratchState = scratch.isActive && useEditorStore.getState().followPlayback
        ? scratch.getScratchDisplayState(rowHeightRef.current) : null;
      if (scratchState) {
        currentRow = scratchState.row;
        activePatternIdx = scratchState.pattern;
        smoothOffset = scratchState.smoothOffset;
        wasmRowClockRef.current.hold(scratchState.row, scratchState.smoothOffset / rowHeightRef.current, performance.now());
      } else if (wasmPos.active) {
        const at = wasmGridPosition(wasmPos, channelRows, performance.now(), wasmRowClockRef.current,
          { patternOrder: trackerState.patternOrder, held: wasmPatternRef.current, fallback: unnamedPattern, rowsOf: patternRows });
        currentRow = at.row;
        rowProgress = at.rowProgress;
        if (getEffectiveSmoothScrolling()) smoothOffset = at.scroll * rowHeightRef.current;
        activePatternIdx = at.resolved.pattern;
        songPosition = at.resolved.songPosition;
        wasmPatternRef.current = at.resolved.held;
      } else if (isPlaying && useEditorStore.getState().followPlayback) {
        // Follow ON: ride the play head. Follow OFF (scroll-lock): currentRow
        // stays on the edit cursor (init above) so the view freezes while the
        // song plays and rows can be repositioned/edited live (FT2).
        const replayer  = getTrackerReplayer();
        const audioTime = displayRingTime(Tone.getContext().rawContext as AudioContext);
        const audioState = replayer.getStateAtTime(audioTime);

        if (audioState) {
          currentRow       = audioState.row;
          activePatternIdx = audioState.pattern;
          songPosition     = audioState.position;

          // Compute smooth offset for worker rendering
          if (audioState.duration > 0) {
            rowProgress = Math.min(Math.max(
              (audioTime - audioState.time) / audioState.duration, 0), 1);
            if (getEffectiveSmoothScrolling()) smoothOffset = rowProgress * rowHeightRef.current;
          }
        } else {
          // UADE / opaque playback: replayer has no state, use transport store row
          currentRow = transportState.currentRow;
          activePatternIdx = unnamedPattern;
        }
      }
      // The play head is in another pattern than this pane shows: the pane rests on its own cursor.
      const playheadElsewhere = pane !== undefined && activePatternIdx !== view.patternIndex;
      if (playheadElsewhere) {
        currentRow = view.cursor.rowIndex;
        activePatternIdx = view.patternIndex;
        smoothOffset = 0;
        songPosition = undefined;
      }

      // Send playback state to worker EVERY frame during playback
      // The main thread has accurate replayer state, worker just renders it
      // Treat WASM engine position as "playing" for the worker's rendering
      const effectiveIsPlaying = (isPlaying || wasmPos.active) && !playheadElsewhere;
      const shouldSendUpdate = effectiveIsPlaying ||
        currentRow !== prevRow ||
        activePatternIdx !== prevPattern ||
        effectiveIsPlaying !== prevPlaying;

      if (shouldSendUpdate) {
        if (!prevPlaying && effectiveIsPlaying) {
          console.log(`[Canvas DOM] playback started: row=${currentRow} pattern=${activePatternIdx} wasmActive=${wasmPos.active} bridge=${!!bridgeRef.current}`);
        }
        prevRow = currentRow;
        prevPattern = activePatternIdx;
        prevPlaying = effectiveIsPlaying;
        bridgeRef.current?.post({
          type:         'playback',
          row:          currentRow,
          smoothOffset, // Send the accurately computed offset
          patternIndex: activePatternIdx,
          isPlaying:    effectiveIsPlaying,
          channelRows: playheadElsewhere ? undefined : channelRows,
          bpm:          transportState.bpm,
          speed:        transportState.speed,
          smoothScrolling: getEffectiveSmoothScrolling(),
          songPosition,
        } as any);
      }

      // Update overlay positions — row 0 must align with where the canvas draws row 0.
      // Canvas draws row r at: baseY + (r - vStart) * rh.
      // Row 0 on canvas: baseY - vStart * rh = centerLineTop - currentRow * rh - smoothOffset.
      // Overlay has row r at internal y = r * rh, so overlay.top must equal that.

      const h = dimensions.height;
      const rh = rowHeightRef.current;
      const { centerLineTop, topLines } = editRowWindow(h, rh, gridReferenceHeight());
      const vStart       = currentRow - topLines;
      const baseY        = centerLineTop - topLines * rh - smoothOffset;
      const overlayTop   = centerLineTop - currentRow * rh - smoothOffset;

      scrollYRef.current       = baseY;
      overlayTopRef.current    = overlayTop;
      visibleStartRef.current  = vStart;
      writeFocusRows(focusLanesRef.current, overlayTop, centerLineTop);
      if (macroOverlayRef.current) {
        macroOverlayRef.current.style.top = `${overlayTop}px`;
      }
      if (automationOverlayRef.current) {
        automationOverlayRef.current.style.top = `${overlayTop}px`;
        // Update clipPath imperatively from current refs so it always matches
        // the live channel layout, even right after a fullscreen toggle.
        const offsets = channelOffsetsRef.current;
        const widths = channelWidthsRef.current;
        if (offsets.length > 0 && widths.length > 0) {
          // The global lane sits left of channel 0; clipping at channel 0 hid it.
            const leftClip = (offsets[0] ?? lnwPxRef.current) - globalLanePxRef.current;
          const lastIdx = offsets.length - 1;
          const rightEdge = (offsets[lastIdx] ?? 0) + (widths[lastIdx] ?? 0) + LANE_OPEN_W; // the last channel's open lane lies over its right edge
          const rightClip = Math.max(0, dimensions.width - rightEdge);
          automationOverlayRef.current.style.clipPath = `inset(0px ${rightClip}px 0px ${leftClip}px)`;
        }
      }

      // Peer cursor overlay — thin caret at peer's channel + row
      if (peerCursorDivRef.current) {
        const pc = peerCursorRef.current;
        const curPatIdx = view.patternIndex;
        const offsets = channelOffsetsRef.current;
        if (pc.active && pc.patternIndex === curPatIdx && offsets.length > pc.channel) {
          const py = baseY + (pc.row - vStart) * rh;
          // +8 accounts for the internal channel padding before the note column starts
          const px = offsets[pc.channel] - scrollLeftRef.current + 8 * fitScaleRef.current;
          peerCursorDivRef.current.style.display = 'block';
          peerCursorDivRef.current.style.transform = `translate(${px}px, ${py}px)`;
        } else {
          peerCursorDivRef.current.style.display = 'none';
        }
      }

      // Peer selection rectangle
      if (peerSelectionDivRef.current) {
        const ps = peerSelectionRef.current;
        const curPatIdx = view.patternIndex;
        if (ps && ps.patternIndex === curPatIdx) {
          const offsets = channelOffsetsRef.current;
          const widths = channelWidthsRef.current;
          const startCh = Math.min(ps.startChannel, ps.endChannel);
          const endCh   = Math.max(ps.startChannel, ps.endChannel);
          const startRow = Math.min(ps.startRow, ps.endRow);
          const endRow   = Math.max(ps.startRow, ps.endRow);
          if (offsets.length > endCh) {
            const left   = offsets[startCh] + lnwPxRef.current - scrollLeftRef.current;
            const width  = offsets[endCh] + widths[endCh] - offsets[startCh];
            const top    = baseY + (startRow - vStart) * rh;
            const height = (endRow - startRow + 1) * rh;
            peerSelectionDivRef.current.style.display = 'block';
            peerSelectionDivRef.current.style.left = `${left}px`;
            peerSelectionDivRef.current.style.top = `${top}px`;
            peerSelectionDivRef.current.style.width = `${width}px`;
            peerSelectionDivRef.current.style.height = `${height}px`;
          }
        } else {
          peerSelectionDivRef.current.style.display = 'none';
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsubWake.forEach((u) => u());
      wakeEditorLoopRef.current = null;
    };
  }, [dimensions.height, dimensions.width]); // re-run if dimensions change

  // Any render (a prop such as format mode or row height changed) wakes a
  // sleeping loop so it draws from the new values.
  useEffect(() => { wakeEditorLoopRef.current?.(); });


  // Handle resize
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setDimensions({ width, height });
          if (canvasRef.current && !('sizedByWorker' in canvasRef.current.dataset)) {
            canvasRef.current.style.width  = `${width}px`;
            canvasRef.current.style.height = `${height}px`;
          }
        }
      }
    });

    resizeObserver.observe(container);
    const rect = container.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setDimensions({ width: rect.width, height: rect.height });
      if (canvasRef.current && !('sizedByWorker' in canvasRef.current.dataset)) {
        canvasRef.current.style.width  = `${rect.width}px`;
        canvasRef.current.style.height = `${rect.height}px`;
      }
    }

    return () => resizeObserver.disconnect();
  }, []);

  // Reset horizontal scroll when all channels fit in viewport
  useEffect(() => {
    if (allChannelsFit && scrollLeft > 0) {
      scrollLeftRef.current = 0;
      layoutOut.scrollLeft = 0; notifyChannelLayout();
      bridgeRef.current?.post({ type: 'scroll', x: 0 });
      setScrollLeft(0);
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = 0;
      if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = 0;
    }
  }, [allChannelsFit, scrollLeft]);

  // Handle mouse wheel for scrolling
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const isPlaying = useTransportStore.getState().isPlaying && playheadInPane(pane);
      const uiState = useUIStore.getState();
      const isDJView = uiState.activeView === 'dj';
      const scratchToggleOn = uiState.scratchEnabled;

      // Determine if scratch should be active:
      // - Always in DJ view
      // - Always if scratch toggle is ON
      // - Only during playback if toggle is OFF
      const shouldUseScratch = isDJView || scratchToggleOn || isPlaying;

      // Route vertical scroll to scratch controller when appropriate
      if (shouldUseScratch && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        const scratch = getTrackerScratchController();
        scratch.onScrollDelta(e.deltaY, performance.now(), e.deltaMode);
        return;
      }

      // Normal scroll behavior when scratch is not active
      if (isPlaying) return; // Horizontal scroll disabled during playback

      // Vertical scroll - move cursor
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        const delta = Math.sign(e.deltaY) * 2;
        const state = useTrackerStore.getState();
        const pattern = state.patterns[paneView(pane).patternIndex];
        if (!pattern) return;

        const currentRow = paneView(pane).cursor.rowIndex;
        // Allow scrolling beyond pattern boundaries to see ghost patterns
        const newRow = Math.min(pattern.length + 32, currentRow + delta); // Allow scrolling 32 rows into next pattern
        movePaneToRow(pane, newRow);
      } else {
        // Horizontal scroll - scroll channels STEPPED (one by one)
        // Use totalChannelsWidth from useMemo for consistency
        const maxScroll = Math.max(0, lnwPx + totalChannelsWidth + addChannelPx - container.clientWidth);

        if (maxScroll > 0) {
          // Accumulate scroll delta for resistance
          scrollAccumulatorRef.current += e.deltaX;
          
          const SCROLL_THRESHOLD = 50; // Resistance threshold in pixels
          
          if (Math.abs(scrollAccumulatorRef.current) > SCROLL_THRESHOLD) {
            const direction = Math.sign(scrollAccumulatorRef.current);
            
            // Reset accumulator after triggering
            scrollAccumulatorRef.current = 0;

            if (direction === 0) return;

            // Find current leftmost visible channel
            let currentCh = 0;
            for (let i = 0; i < channelOffsets.length; i++) {
              const targetScroll = channelOffsets[i] - lnwPx;
              if (targetScroll <= scrollLeft + 5) { // +5 epsilon
                currentCh = i;
              } else {
                break;
              }
            }

            let nextCh = currentCh + direction;
            nextCh = Math.max(0, Math.min(channelOffsets.length - 1, nextCh));
            
            const newScrollLeft = Math.max(0, Math.min(maxScroll, channelOffsets[nextCh] - lnwPx));

            // Post directly to worker — no React re-render needed for canvas
            scrollLeftRef.current = newScrollLeft;
            layoutOut.scrollLeft = newScrollLeft;
            // An aligned matrix publishes the shared position; the main editor adopts it below.
            if (alignToMainLayout) publishSharedScrollLeft(newScrollLeft);
            else notifyChannelLayout();
            bridgeRef.current?.post({ type: 'scroll', x: newScrollLeft });

            setScrollLeft(newScrollLeft);
            if (headerScrollRef.current) {
              headerScrollRef.current.scrollLeft = newScrollLeft;
            }
            if (bottomScrollRef.current) {
              bottomScrollRef.current.scrollLeft = newScrollLeft;
            }
          }
        }
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [scrollLeft, totalChannelsWidth, dimensions.width, channelOffsets, lnwPx, layoutOut, pane]);

  // Handle header scroll sync — post to worker immediately (no React delay)
  const handleHeaderScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const left = e.currentTarget.scrollLeft;
    scrollLeftRef.current = left;
    layoutOut.scrollLeft = left; notifyChannelLayout();
    bridgeRef.current?.post({ type: 'scroll', x: left });
    setScrollLeft(left);
    if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = left;
  }, [layoutOut]);

  // Handle bottom scroll sync — post to worker immediately
  const handleBottomScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const left = e.currentTarget.scrollLeft;
    scrollLeftRef.current = left;
    layoutOut.scrollLeft = left; notifyChannelLayout();
    bridgeRef.current?.post({ type: 'scroll', x: left });
    setScrollLeft(left);
    if (headerScrollRef.current) headerScrollRef.current.scrollLeft = left;
  }, [layoutOut]);

  // An aligned sub-editor scrolls sideways with the main editor.
  useEffect(() => {
    if (!alignToMainLayout) return;
    const follow = () => {
      const left = channelLayout.scrollLeft;
      if (left === scrollLeftRef.current) return;
      scrollLeftRef.current = left;
      layoutOut.scrollLeft = left;
      bridgeRef.current?.post({ type: 'scroll', x: left });
      setScrollLeft(left);
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = left;
      if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = left;
    };
    follow();
    return subscribeChannelLayout(follow);
  }, [alignToMainLayout, layoutOut]);

  // The main editor owns the one scrollbar; it adopts a position the aligned matrix scrolled to.
  useEffect(() => {
    if (alignToMainLayout || hideVUMeters || !paneActive) return;
    return subscribeChannelLayout(() => {
      const left = channelLayout.scrollLeft;
      if (left === scrollLeftRef.current) return;
      scrollLeftRef.current = left;
      bridgeRef.current?.post({ type: 'scroll', x: left });
      setScrollLeft(left);
      if (headerScrollRef.current) headerScrollRef.current.scrollLeft = left;
      if (bottomScrollRef.current) bottomScrollRef.current.scrollLeft = left;
    });
  }, [alignToMainLayout, hideVUMeters, paneActive]);

  // NOTE: webglUnsupported (iOS) no longer short-circuits here.
  // The main-thread Canvas2D renderer effect above creates a canvas in containerRef
  // and runs a RAF loop — the component falls through to the normal render path below.

  if (!pattern && !isFormatMode) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-muted">
        No pattern loaded
      </div>
    );
  }

  const mobileChannel = pattern?.channels[mobileChannelIndex];
  // The transport bar above already names the selected instrument: a channel carrying that same name
  // shows its channel number here (owner 2026-12-26: the name stood twice). Typing still renames it.
  const mobileChannelLabel = mobileChannel?.name && mobileChannel.name !== selectedInstrumentName ? mobileChannel.name : '';
  // Note: trigger levels are animation-driven and updated via RAF - provide defaults for render
  const mobileTrigger = { level: 0, triggered: false };

  return (
    <div className={`flex flex-col ${fitRows ? 'min-h-0' : 'h-full'}`} onContextMenuCapture={(e) => { e.preventDefault(); }}>
      {/* A phone held sideways: one name per column. A tap goes to the channel, a tap on the cursor's channel opens its tools. */}
      {isMobile && !!channelsInSight && !isFormatMode && (
        <div data-channel-names className="relative h-8 flex-shrink-0 overflow-hidden border-b border-dark-border bg-dark-bgTertiary">
          {(pattern?.channels ?? []).map((channel, i) => {
            const left = (channelOffsets[i] ?? 0) - scrollLeft, width = channelWidths[i] ?? 0;
            if (width <= 0 || left + width <= lnwCanvasPx || left >= dimensions.width) return null;
            const color = channelColorOf(i, channel.color) ?? instrumentColors[channel.instrumentId ?? -1]?.[0];
            const here = i === mobileChannelIndex;
            return (
              // data-ft-free-height: the name fills its 31 px row in the pixel looks too, whose one control height
              // (24 px, 44 px on a phone) would leave it short of the row or hang it out of it
              <button key={i} type="button" data-ui="button" data-ft-free-height="" aria-pressed={here} aria-label={`Channel ${i + 1}${here ? ', open its tools' : ''}`}
                onClick={() => { if (here) setChannelTools((shown) => !shown); else { setChannelTools(false); moveCursorToChannelAndColumn(i, 'note'); } }}
                className={`absolute bottom-0 top-0 truncate border-l-2 px-1.5 text-left text-[11px] ${here ? 'bg-dark-bgActive' : ''} ${channel.muted ? 'opacity-40' : ''}`}
                style={{ left, width, borderColor: color ?? 'var(--color-border-light)', color: color ?? 'var(--color-text-secondary)' }}>
                {channel.name || `Channel ${i + 1}`}
              </button>
            );
          })}
          {/* Over the names that scroll under the row numbers. */}
          <div className="absolute bottom-0 left-0 top-0 bg-dark-bgTertiary" style={{ width: lnwCanvasPx }} />
        </div>
      )}
      {/* Mobile Channel Header */}
      {isMobile && (!channelInBar || isFormatMode) && (!channelsInSight || isFormatMode || channelTools) && (
        <div className={`${channelsInSight && !isFormatMode ? 'absolute left-0 right-0 top-8 z-30 shadow-xl' : 'relative'} flex-shrink-0 bg-dark-bgTertiary border-b border-dark-border touch-none flex flex-wrap items-center justify-center`} {...channelHeaderGestures}>
          {/* One row from 360 px wide (200 + three 44 px buttons): a second row cost the grid 52 px. No padding above
              and below: on a phone every 8 px is part of a pattern row. */}
          <div className="flex-1 min-w-[200px] flex items-center justify-between gap-1 px-1">
            <button
              onClick={handleHeaderSwipeRight}
              disabled={mobileChannelIndex <= 0}
              aria-label="Previous channel"
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors ${
                mobileChannelIndex <= 0 ? 'text-text-muted opacity-30' : 'text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              <ChevronLeft size={20} />
            </button>

            <div className="flex-1 min-w-0 flex items-center justify-center gap-2">
              <input
                type="text"
                aria-label="Channel name"
                className="bg-dark-bg border border-dark-border rounded px-3 min-h-[44px] text-xs text-center focus:border-accent-primary outline-none min-w-0 w-full max-w-[180px] placeholder:text-current placeholder:opacity-100"
                style={{ color: mobileChannel?.color || 'var(--color-accent)' }}
                value={mobileChannelLabel}
                placeholder={`Channel ${mobileChannelIndex + 1}`}
                onChange={(e) => updateChannelName(mobileChannelIndex, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              />
              <span className="text-[10px] text-text-muted font-mono">
                {mobileChannelIndex + 1}/{pattern?.channels.length ?? 0}
              </span>
              <ChannelVUMeter level={mobileTrigger.level} isActive={mobileTrigger.triggered} />
            </div>

            <button
              onClick={handleHeaderSwipeLeft}
              disabled={mobileChannelIndex >= (pattern?.channels.length ?? 0) - 1}
              aria-label="Next channel"
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-colors ${
                mobileChannelIndex >= (pattern?.channels.length ?? 0) - 1 ? 'text-text-muted opacity-30' : 'text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              <ChevronRight size={20} />
            </button>
          </div>

          <div className="flex items-center justify-center px-1 py-1">
            <button data-ui="button"
              onClick={() => toggleChannelMute(mobileChannelIndex)}
              aria-label="Mute" aria-pressed={!!mobileChannel?.muted}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded transition-colors ${
                mobileChannel?.muted ? 'bg-accent-error/20 text-accent-error' : 'text-text-muted hover:bg-dark-bgHover'
              }`}
            >
              {mobileChannel?.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
            <button data-ui="button"
              onClick={() => toggleChannelSolo(mobileChannelIndex)}
              aria-label="Solo" aria-pressed={!!mobileChannel?.solo}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded transition-colors ${
                mobileChannel?.solo ? 'bg-accent-primary/20 text-accent-primary' : 'text-text-muted hover:bg-dark-bgHover'
              }`}
            >
              <Headphones size={14} />
            </button>
            <ChannelColorPicker
              currentColor={mobileChannel?.color}
              onColorSelect={(color) => setChannelColor(mobileChannelIndex, color)}
              buttonClassName="!min-w-[44px] !min-h-[44px] !w-11 !h-11"
            />
            <ChannelFxChip channelIndex={mobileChannelIndex} />
          </div>
        </div>
      )}

      {/* Desktop Channel Header */}
      {!isMobile && (
        <>
          {/* Top Scrollbar */}
          <div
            ref={bottomScrollRef}
            onScroll={handleBottomScroll}
            className={`flex-shrink-0 h-3 bg-dark-bgTertiary border-b border-dark-border overflow-x-auto scrollbar-always ${allChannelsFit || alignToMainLayout ? 'hidden' : ''}`}
            style={{ paddingLeft: lnwPx }}
          >
            <div style={{ width: totalChannelsWidth + addChannelPx, height: 1 }} />
          </div>

          {/* Horizontal global lane removed — global FX now lives as a
              vertical column to the left of channel 1 (rendered inside the
              canvas overlay area). See globalLaneVisible / globalLanePx. */}

          {isFormatMode && formatColumns && formatChannels ? (
            <div className="flex-shrink-0 bg-dark-bgTertiary border-b border-dark-border z-20">
              {/* Row 1: channel headers — full controls for pattern channels, label-only for synthetic */}
              <div className="flex h-[28px]">
                <div
                  data-gutter-head
                  className="flex-shrink-0 overflow-hidden border-r border-dark-border flex items-center justify-center text-text-muted text-xs font-medium"
                  style={{ width: lnwPx }}
                >
                  {gutterHead}
                </div>
                <div
                  ref={headerScrollRef}
                  onScroll={handleHeaderScroll}
                  className="overflow-x-hidden overflow-y-hidden flex-1"
                  data-vu-scroll
                >
                  <div className="flex" style={{ width: totalChannelsWidth - lnwPx, marginLeft: centerPadding }}>
                    {/* GLOBAL FX lane header — sits to the left of channel 1.
                        Bus-wide dub params + song-level transport curves live
                        on this lane (channelIndex = -1). */}
                    {globalLaneVisible && (
                      <GlobalLaneHeader width={globalLanePx} patternId={pattern?.id} patternLength={pattern?.length ?? 0} />
                    )}
                    {formatChannels.map((ch, idx) => {
                      const channel = ch.isPatternChannel ? pattern?.channels[idx] : undefined;
                      const isCollapsed = channel?.collapsed;
                      const channelWidth = channelWidths[idx];
                      if (channelWidth <= 0) return null; // hidden (FormatChannel.hidden)
                      const isActive = idx === activeChannelIndex;
                      const chColor = channel ? channelColorOf(idx, channel.color) : undefined;
                      const stripe = chColor ?? instrumentColors[channel?.instrumentId ?? -1]?.[0]; // own (or role) colour, else its instrument's

                      return (
                        <div
                          key={idx}
                          data-channel-header={idx}
                          onContextMenu={(e) => openChannelHeaderMenu(e, idx)}
                          className={`flex-shrink-0 flex items-center justify-between gap-1 ${isCollapsed ? 'px-1' : 'px-2'} py-1
                            border-r border-dark-border transition-colors relative
                            ${channel?.muted ? 'opacity-50' : ''}
                            ${channel?.solo ? 'bg-accent-primary/10' : ''}`}
                          style={{ width: channelWidth }}
                        >
                          <ChannelHeaderMarks color={stripe} active={isActive && !!channel} />
                          {/* Pattern channel: full controls */}
                          {channel && !isCollapsed && (() => {
                            const ROLE_CYCLE = [null, ...DUB_ROLE_OPTIONS.map(o => o.value)];
                            const userRole = mixerChannels[idx]?.dubRole ?? null;
                            const autoRole = autoRoles[idx] ?? null;
                            const roleText = channelRoleLabel(userRole, autoRole);
                            const chipClass = userRole === 'empty'
                              ? 'text-accent-error border-accent-error/40'
                              : userRole
                                ? 'text-accent-highlight border-accent-highlight/40'
                                : 'text-text-muted border-dark-borderLight';
                            const cycleRole = () => {
                              const cur = ROLE_CYCLE.indexOf(userRole);
                              const next = ROLE_CYCLE[(cur + 1) % ROLE_CYCLE.length];
                              setChannelRole(idx, next ?? null);
                            };
                            return (
                            <>
                              <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
                                <span
                                  className="font-mono text-[11px] flex-shrink-0 text-text-secondary"
                                >
                                  {(idx + 1).toString().padStart(2, '0')}
                                </span>
                                {showChannelNames && (onOffChannelHeader
                                  ? <span className="font-mono text-[10px] text-text-primary">{channel.muted ? 'Off' : 'On'}</span>
                                  : <input
                                      type="text"
                                      className="bg-transparent border-none outline-none font-mono text-[10px] font-bold text-text-primary focus:text-accent-primary transition-colors min-w-0 flex-1 overflow-hidden text-ellipsis uppercase px-0 placeholder:text-text-muted/50"
                                      value={channel.name || ''}
                                      placeholder={`CH${idx + 1}`}
                                      onChange={(e) => updateChannelName(idx, e.target.value)}
                                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                      title={`Click to rename channel (Short: ${channel.shortName || (idx + 1)})`}
                                    />
                                )}
                                {sourcePatternLabel && <SourcePatternLabel pane={pane} channel={idx} {...sourcePatternLabel} />}
                                <button data-ui="button"
                                  onClick={cycleRole}
                                  className={`flex-shrink-0 font-mono text-[8px] leading-none px-0.5 py-0.5 rounded border transition-colors ${chipClass}`}
                                  title={userRole ? `Role: ${roleText} (locked) — click to cycle. AutoDub targets this channel as ${roleText}.` : `Role: auto (${roleText}) — click to lock`}
                                >
                                  {roleText.toUpperCase()}
                                </button>
                                <div className="flex-shrink-0">
                                  <ChannelVUMeter level={0} isActive={false} />
                                </div>
                              </div>
                              <ChannelHeaderButtons
                                  channelIndex={idx}
                                  channel={channel}
                                  patternId={pattern?.id ?? ''}
                                  patternLength={pattern?.length ?? 0}
                                  headerWidth={channelWidth}
                                  labelMinPx={FORMAT_HEADER_LABEL_MIN_PX + channelFxChipRoom(channelsWithFx[idx] === '1')}
                                  automationChannelIndex={channelAutomationPickers ? idx + formatChannelOffset : null}
                                  menuHandlers={channelMenuHandlers}
                                  onColor={(color) => setChannelColor(idx, color)}
                                  onMute={() => toggleChannelMute(idx)}
                                  onSolo={() => toggleChannelSolo(idx)}
                                  onCollapse={() => _toggleChannelCollapse(idx)}
                                />
                            </>
                            );
                          })()}

                          {/* Pattern channel collapsed state */}
                          {channel && isCollapsed && (
                            <CollapsedChannelHeader
                              index={idx}
                              muted={channel.muted}
                              solo={channel.solo}
                              onMute={() => toggleChannelMute(idx)}
                              onSolo={() => toggleChannelSolo(idx)}
                              onExpand={() => _toggleChannelCollapse(idx)}
                            />
                          )}

                          {/* Synthetic / table channel: label only */}
                          {!channel && (
                            <span className="font-bold font-mono text-[11px] text-accent-primary opacity-80 truncate">
                              {ch.label || `CH ${(idx + 1).toString().padStart(2, '0')}`}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              {/* Row 2: column labels (20px); left out where it would only repeat row 1 (order lists) */}
              {!formatColumnLabelsRepeatHeader(formatChannels, formatColumns) && (
              <div className="flex h-[20px] border-t border-dark-border">
                <div className="flex-shrink-0 border-r border-dark-border" style={{ width: lnwPx }} />
                <div className="overflow-hidden flex-1">
                  {/* h-full: the labels are absolute, so without it this row collapses to 0 px and hides them */}
                  <div className="flex h-full" style={{ width: totalChannelsWidth - lnwPx, marginLeft: centerPadding }}>
                    {formatChannels.map((ch, chIdx) => {
                      if (channelWidths[chIdx] <= 0) return null; // hidden (FormatChannel.hidden)
                      const chCols = ch.columns ?? formatColumns;
                      const lefts = formatColumnLefts(chCols, channelWidths[chIdx] / fitScale, CHAR_WIDTH);
                      return (
                        <div
                          key={chIdx}
                          className="flex-shrink-0 relative border-r border-dark-border"
                          style={{ width: channelWidths[chIdx] }}
                        >
                          {chCols.map((col, ci) => {
                            // The column's slot (glyphs plus half a gap each side), so the label centres over the glyphs.
                            const colLeft = (lefts[ci] - FORMAT_COLUMN_GAP / 2) * fitScale;
                            const colWidth = (columnChars(col) * CHAR_WIDTH + FORMAT_COLUMN_GAP) * fitScale;
                            return (
                              <span
                                key={ci}
                                className="absolute top-0 bottom-0 flex items-center justify-center text-[9px] font-mono uppercase truncate pointer-events-none"
                                style={{
                                  left: colLeft,
                                  width: colWidth,
                                  opacity: 0.55,
                                }}
                              >
                                {col.label}
                              </span>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              )}
            </div>
          ) : (
            <div className="flex-shrink-0 bg-dark-bgTertiary border-dark-border z-20 relative h-[28px]">
              <div className="flex h-full">
              {/* Row number column header */}
              <div data-gutter-head className="flex-shrink-0 overflow-hidden text-text-muted text-xs font-medium text-center border-r border-dark-border flex items-center justify-center"
                   style={{ width: lnwPx }}>
                {gutterHead}
              </div>

              {/* Scrollable channel headers */}
              <div
                ref={headerScrollRef}
                onScroll={handleHeaderScroll}
                className="overflow-x-hidden overflow-y-hidden flex-1"
                data-vu-scroll
              >
                <div className="flex h-full" style={{ width: totalChannelsWidth + addChannelPx, marginLeft: centerPadding }}>
                  {/* GLOBAL FX lane header — sits to the left of channel 1.
                      Bus-wide dub params + song-level transport curves live
                      on this lane (channelIndex = -1). */}
                  {globalLaneVisible && (
                    <GlobalLaneHeader width={globalLanePx} patternId={pattern?.id} patternLength={pattern?.length ?? 0} />
                  )}
                  {(pattern?.channels ?? []).map((channel, idx) => {
                    // Trigger levels are animation-driven via RAF; ChannelVUMeter is disabled
                    const trigger = { level: 0, triggered: false };
                    const channelWidth = channelWidths[idx];
                    if (channelWidth <= 0) return null; // hidden: no data in any pattern

                    const isCollapsed = channel.collapsed;
                    const isActive = idx === activeChannelIndex;
                    const chColor = channelColorOf(idx, channel.color);
                    const stripe = chColor ?? instrumentColors[channel.instrumentId ?? -1]?.[0]; // own (or role) colour, else its instrument's

                    return (
                      <div
                        key={channel.id}
                        data-channel-header={idx}
                        onContextMenu={(e) => openChannelHeaderMenu(e, idx)}
                        className={`flex-shrink-0 flex items-center justify-between gap-1 ${isCollapsed ? 'px-1' : 'px-2'} py-1
                          border-r border-dark-border ${drawnEffectCols ? 'transition-[width] motion-reduce:transition-none' : 'transition-colors'} relative
                          ${channel.muted ? 'opacity-50' : ''}
                          ${channel.solo ? 'bg-accent-primary/10' : ''}`}
                        style={{
                          width: channelWidth,
                          // The slide of the grid's columns (layoutTween.ts): same time, same cubic ease-out.
                          ...(drawnEffectCols && { transitionDuration: `${EFFECT_COLUMNS_TWEEN_MS}ms`, transitionTimingFunction: 'cubic-bezier(0.33, 1, 0.68, 1)' }),
                        }}
                      >
                        <ChannelHeaderMarks color={stripe} active={isActive} />
                        {!isCollapsed && (
                          <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
                          <span
                            className="font-mono text-[11px] flex-shrink-0 text-text-secondary"
                          >
                            {(idx + 1).toString().padStart(2, '0')}
                          </span>
                          {showChannelNames && (onOffChannelHeader
                            ? <span className="font-mono text-[10px] text-text-primary">{channel.muted ? 'Off' : 'On'}</span>
                            : <input
                                type="text"
                                className="bg-transparent border-none outline-none font-mono text-[10px] font-bold text-text-primary focus:text-accent-primary transition-colors min-w-0 flex-1 overflow-hidden text-ellipsis uppercase px-0 placeholder:text-text-muted/50"
                                value={channel.name || ''}
                                placeholder={`CH${idx + 1}`}
                                onChange={(e) => updateChannelName(idx, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    (e.target as HTMLInputElement).blur();
                                  }
                                }}
                                title={`Click to rename channel (Short: ${channel.shortName || (idx + 1)})`}
                              />
                          )}
                          {sourcePatternLabel && <SourcePatternLabel pane={pane} channel={idx} {...sourcePatternLabel} />}
                          <div className="flex-shrink-0">
                            <ChannelVUMeter level={trigger.level} isActive={trigger.triggered} />
                          </div>
                        </div>
                        )}

                        {!isCollapsed && (
                          <ChannelHeaderButtons
                            channelIndex={idx}
                            channel={channel}
                            patternId={pattern?.id ?? ''}
                            patternLength={pattern?.length ?? 0}
                            headerWidth={channelWidth}
                            labelMinPx={HEADER_LABEL_MIN_PX + channelFxChipRoom(channelsWithFx[idx] === '1')}
                            automationChannelIndex={channelAutomationPickers ? idx + formatChannelOffset : null}
                            canFocusLanes={focusAllowed}
                            menuHandlers={channelMenuHandlers}
                            onColor={(color) => setChannelColor(idx, color)}
                            onMute={() => toggleChannelMute(idx)}
                            onSolo={() => toggleChannelSolo(idx)}
                            onCollapse={() => _toggleChannelCollapse(idx)}
                          />
                        )}

                        {/* Collapsed state: channel number plus mute, solo and expand */}
                        {isCollapsed && (
                          <CollapsedChannelHeader
                            index={idx}
                            muted={channel.muted}
                            solo={channel.solo}
                            onMute={() => toggleChannelMute(idx)}
                            onSolo={() => toggleChannelSolo(idx)}
                            onExpand={() => _toggleChannelCollapse(idx)}
                          />
                        )}
                      </div>
                    );
                  })}

                  {/* Add channel button */}
                  {showAddChannel && (
                    <div style={{ width: ADD_CHANNEL_BUTTON_PX }} className="flex-shrink-0 flex items-center justify-center border-r border-dark-border">
                      <Button variant="default" size="md" onClick={addChannel} className="h-6 !px-1.5" title="Add Channel" aria-label="Add Channel">
                        <Plus size={14} />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
                        </div>
                      </div>
          )}
                  </>
                )}
          
                {/* Canvas Pattern Grid */}
                <div
                  ref={containerRef}
                  className={`flex-1 relative overflow-hidden touch-none focus:outline-none focus:ring-1 focus:ring-accent-primary/30 ${trackerVisualBg ? 'bg-transparent' : 'bg-dark-bg'} ${recordModeBorderClass(recordMode)}`}
                  data-pattern-editor="true"
                  // Row height as the worker draws it (the canvas's own fitScale, not the published trackerScale).
                  style={fitRows ? { flex: '0 1 auto', minHeight: 0, height: fitRows * Math.round(baseRowUnits * fitScale) } : undefined}
                  {...(separateEditor ? { [POSITION_MATRIX_ATTR]: 'true' } : {})}
        /* No min height: the dub deck takes up to 75cqh of this column, and a floor
           here made the grid overflow its slot and paint over the deck's top. */
        tabIndex={0}
        onContextMenu={handleContextMenu}
        onDoubleClick={() => { openNamedEffectPicker(); }} // a named effect cell (the first click put the cursor on it): its command list
        onPointerDown={handleMouseDown as React.PointerEventHandler}
        onPointerMove={handleMouseMove as React.PointerEventHandler}
        onPointerUp={handleMouseUp as React.PointerEventHandler}
        onPointerLeave={() => { onHoverEnd(); if (!isScratchDragRef.current && !isDragging) handleMouseUp(); }}
        onWheel={(e) => { onHoverEnd(); handleWheel(e); }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        {...patternGestures}
      >
        {effectHoverTooltip}
        {edgeFadeStyle && <div className="absolute inset-0 pointer-events-none" style={{ ...edgeFadeStyle, zIndex: 5 }} />}
        {workerStarting && (
          <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none text-[10px] font-mono text-text-muted">
            Starting pattern editor...
          </div>
        )}
        {/* Visual background — rendered inside the grid container so it doesn't bleed into channel headers */}
        {trackerVisualBg && dimensions.width > 0 && dimensions.height > 0 && (
          <div className="absolute inset-0 z-0 pointer-events-none">
            <TrackerVisualBackground width={dimensions.width} height={dimensions.height} />
          </div>
        )}
        {/* VU Meters overlay — hidden when explicitly disabled (e.g. perf list sub-editor) */}
        {!hideVUMeters && (
        <div
          className="absolute right-0 pointer-events-none overflow-hidden"
          style={{ top: 0, left: lnwCanvasPx, bottom: 48, zIndex: 1 }}
        >
          <ChannelVUMeters
            channelOffsets={channelOffsets}
            channelWidths={channelWidths}
            meterCenters={meterCenters}
            scrollLeft={scrollLeft}
            editRowBand={editRowBand(dimensions.height, rowHeight, referenceHeight, fitScale)}
            channelCount={isFormatMode ? numChannels : undefined}
            scale={fitScale}
            gutter={lnwCanvasPx}
            channelIndexOffset={formatChannelOffset}
            channelColors={vuChannelColors}
          />
        </div>
        )}

        {/* Canvas is created imperatively in useEffect to support OffscreenCanvas transfer */}

        {/* The closed lanes are stripes of bars drawn by the grid renderer (laneRects.ts). The DOM holds only the
            pointer tag and the one open lane: that overlay follows the rows from the RAF loop. */}
        {pattern && (
          <>
            {knobBarsOn && !hideVUMeters && (
              <KnobBarNames
                channels={pattern.channels.map((_, c) => knobBarsOf(c))}
                leftOf={(c) => (channelOffsets[c] ?? 0) + knobColumnLeft(c) - scrollLeft}
                columnWidth={effectCellWidth(CHAR_WIDTH, 'named') * fitScale}
                clipLeft={lnwCanvasPx}
              />
            )}
            {(lanesOn || knobBarsOn) && !hideVUMeters && (
              <LaneHoverTag
                knobBars={knobBarsOn}
                describe={(c, row, parameter, value) => namedKnobReading(pattern.channels[c], row, parameter.slice(HYBRID_LANE.length), value)}
                patternId={pattern.id}
                patternLength={pattern.length}
                cellAt={getCellFromCoords}
                channelOffsets={channelOffsets}
                channelWidths={channelWidths}
                striped={(c) => stripesOf(c) > 0 || knobBarsOf(c) > 0}
                scale={fitScale}
                scrollLeft={scrollLeft}
                onHover={onLaneHover}
              />
            )}
            {(lanesShown || knobBarsOn) && !hideVUMeters && paneActive && editingLane && (() => {
              // The song lane (channel -1) is the fixed column left of channel 1; a channel scrolls sideways with the grid.
              const song = editingLane.channelIndex === -1;
              const ch = editingLane.channelIndex - formatChannelOffset;
              if (song ? !globalLaneVisible : stripesOf(ch) === 0 && knobBarsOf(ch) === 0) return null;
              const laneCurves = useAutomationStore.getState().curves;
              // A knob bar column is painted where it stands, at its own width.
              const knobBar = !song && knobBarsOf(ch) > 0 ? stripeParameters(laneCurves, editingLane.channelIndex, true).indexOf(editingLane.parameter) : -1;
              const knobCellW = effectCellWidth(CHAR_WIDTH, 'named') * fitScale;
              // A channel's open lane lies on its own stripe and over what is to its right; no width changes.
              const box = song ? { left: lnwCanvasPx, width: globalLanePx }
                : knobBar >= 0 ? { left: knobColumnLeft(ch) + knobBar * knobCellW, width: Math.round(knobCellW - KNOB_BAR_GAP * fitScale) }
                : openLaneBox(channelWidths[ch] ?? 0, stripesOf(ch),
                  stripeParameters(laneCurves, editingLane.channelIndex, knobBarsOn ? false : undefined).indexOf(editingLane.parameter), fitScale);
              if (!song && knobBar < 0 && stripesOf(ch) === 0) return null;
              return (
                // The RAF loop clips this overlay to the channel area (clipPath), clear of the row numbers.
                <div
                  ref={automationOverlayRef}
                  style={{ position: 'absolute', top: overlayTopRef.current, left: 0, right: 0, height: pattern.length * rowHeight, pointerEvents: 'none', zIndex: 5 }}
                >
                  <LaneEditLayer
                    key={`${pattern.id}/${editingLane.channelIndex}/${editingLane.parameter}`}
                    patternId={pattern.id}
                    patternLength={pattern.length}
                    rowHeight={rowHeight}
                    channelIndex={editingLane.channelIndex}
                    parameter={editingLane.parameter}
                    left={song ? box.left : (channelOffsets[ch] ?? 0) + box.left - scrollLeft}
                    width={box.width}
                  />
                </div>
              );
            })()}
            {focusCh !== null && pattern && (
              <ChannelFocusLanes
                patternId={pattern.id}
                patternLength={pattern.length}
                rowHeight={rowHeight}
                channelIndex={focusCh + formatChannelOffset}
                left={(channelOffsets[focusCh] ?? 0) + (channelWidths[focusCh] ?? 0) - scrollLeft}
                rowsTop={overlayTopRef.current}
                litTop={editRowTop(dimensions.height, rowHeight, gridReferenceHeight())}
                rowsRef={focusLanesRef}
              />
            )}
            {/* Internal Macro Columns Overlay (only when visible) */}
            {showMacroLanes && (
              <div
                ref={macroOverlayRef}
                style={{
                  position: 'absolute',
                  top: overlayTopRef.current,
                  left: 0,
                  right: 0,
                  height: pattern.length * rowHeight,
                  pointerEvents: 'none',
                  transform: `translateX(${-scrollLeft}px)`
                }}
              >
                <MacroLanes
                  pattern={pattern}
                  rowHeight={rowHeight}
                  channelCount={pattern.channels.length}
                  channelOffsets={channelOffsets}
                  channelWidths={channelWidths}
                  rowNumWidth={lnwPx}
                />
              </div>
            )}
          </>
        )}

        {/* Peer cursor overlay — shown in 'shared' collab mode, cell block at peer's channel */}
        <div
          ref={peerCursorDivRef}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: (CHAR_WIDTH * 3 + 4) * fitScale,
            height: rowHeight,
            display: 'none',
            pointerEvents: 'none',
            backgroundColor: 'rgba(168, 85, 247, 0.55)',
            zIndex: 25,
          }}
        />

        {/* Peer selection rectangle */}
        <div
          ref={peerSelectionDivRef}
          style={{
            position: 'absolute', display: 'none', pointerEvents: 'none', zIndex: 20,
            backgroundColor: 'rgba(168, 85, 247, 0.12)',
            border: '1px solid rgba(168, 85, 247, 0.45)',
            boxSizing: 'border-box',
          }}
        />

        <ChannelHeaderContextMenu
          position={channelHeaderMenu ? { x: channelHeaderMenu.x, y: channelHeaderMenu.y } : null}
          channelIndex={channelHeaderMenu?.channelIndex ?? 0}
          onClose={() => setChannelHeaderMenu(null)}
          handlers={channelMenuHandlers}
        />

        {/* Cell context menu */}
        <CellContextMenu
          channelMenuHandlers={channelMenuHandlers}
          isOpen={cellContextMenu.isOpen}
          position={cellContextMenu.position}
          onClose={cellContextMenu.closeMenu}
          channelIndex={cellContextMenu.cellInfo?.channelIndex ?? 0}
          rowIndex={cellContextMenu.cellInfo?.rowIndex ?? 0}
          onOpenParameterEditor={handleOpenParameterEditor}
          onReverseVisual={() => handleReverseVisual(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onPolyrhythm={() => handlePolyrhythm(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onFibonacci={() => handleFibonacci(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onEuclidean={() => handleEuclidean(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onPingPong={() => handlePingPong(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onGlitch={() => handleGlitch(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onStrobe={() => handleStrobe(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onVisualEcho={() => handleVisualEcho(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onConverge={() => handleConverge(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onSpiral={() => handleSpiral(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onBounce={() => handleBounce(cellContextMenu.cellInfo?.channelIndex ?? 0)}
          onChaos={() => handleChaos(cellContextMenu.cellInfo?.channelIndex ?? 0)}
        />

        {/* Visual Parameter Editor */}
        {parameterEditorState?.isOpen && (
          <ParameterEditor
            onClose={() => setParameterEditorState(null)}
            channelIndex={parameterEditorState.channelIndex}
            startRow={parameterEditorState.startRow}
            endRow={parameterEditorState.endRow}
            field={parameterEditorState.field}
          />
        )}
      </div>
    </div>
  );
});

export default PatternEditorCanvas;
