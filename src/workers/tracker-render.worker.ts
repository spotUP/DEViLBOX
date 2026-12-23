/**
 * Tracker Render Worker — OffscreenCanvas rendering thread
 *
 * Tries WebGL2 first (TrackerGLRenderer); falls back to Canvas2D
 * (TrackerCanvas2DRenderer) when WebGL2 is unavailable (e.g. Safari < 17.4,
 * Chrome with hardware acceleration disabled).
 *
 * Owns the RAF loop. Receives state snapshots via postMessage from the main
 * thread. Main thread is never in the critical rendering path.
 *
 * Click hit-testing is performed here (worker knows exact cell geometry)
 * and results are posted back to the main thread.
 */

import { TrackerGLRenderer } from '../engine/renderer/TrackerGLRenderer';
import { TrackerCanvas2DRenderer } from '../engine/renderer/TrackerCanvas2DRenderer';
import { LayoutHold } from '../engine/renderer/layoutHold';
import { LayoutTween } from '../engine/renderer/layoutTween';
import { editRowTop } from '../lib/tracker/editRowAnchor';
import type {
  TrackerWorkerMsg,
  TrackerWorkerReply,
  PatternSnapshot,
  PatternPreviewSnapshot,
  TrackerLanesSnapshot,
  CursorSnapshot,
  SelectionSnapshot,
  ThemeSnapshot,
  UIStateSnapshot,
  ChannelLayoutSnapshot,
  TrackerRenderInput,
} from '../engine/renderer/worker-types';
import { createWorkerFrameLoop } from './workerFrameLoop';
import { recoverLostContext } from './glContextRecovery';
import { loadThemeFonts, themeAtScale } from './themeFont';
import { hasTd3FlagColumns, td3FlagBlockWidth, td3FlagColumnAt } from '@engine/td3Step';

// Constants (must match PatternEditorCanvas.tsx)
const ROW_HEIGHT   = 24;
const CHAR_WIDTH   = 10;
const LINE_NUMBER_WIDTH = 40;

// ─── Worker state ─────────────────────────────────────────────────────────────

let renderer: TrackerGLRenderer | TrackerCanvas2DRenderer | null = null;
let width  = 800;
let height = 600;
/** Grid height with the dub deck closed (see editRowTop); `height` when no deck is open. */
let referenceHeight = 600;
let dpr    = 1;
/** Pattern scale (fit all channels): the renderer draws in canvas px / scale at dpr * scale. */
let scale  = 1;
/** `prefers-reduced-motion: reduce`, from init; layout changes snap instead of tweening. */
let reducedMotion = false;

let patterns: PatternSnapshot[] = [];
let currentPatternIndex = 0;
let scrollX = 0;
let cursor: CursorSnapshot = { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0 };
let selection: SelectionSnapshot | null = null;
let theme: ThemeSnapshot | null = null;
let ui: UIStateSnapshot = {
  useHex: true,
  blankEmpty: false,
  showGhostPatterns: false,
  columnVisibility: { flag1: false, flag2: false, flag3: false, flag4: false, probability: false },
  trackerVisualBg: false,
  recordMode: false,
  rowHeight: 24,
  rowHighlightInterval: 4,
  rowSecondaryHighlightInterval: 16,
  showBeatLabels: false,
  noteDisplayOffset: 0,
  bookmarks: [],
};
let layout: ChannelLayoutSnapshot = { offsets: [], widths: [], totalWidth: 0 };
let playback: { row: number; smoothOffset: number; patternIndex: number; isPlaying: boolean; channelRows?: number[] } = { row: 0, smoothOffset: 0, patternIndex: 0, isPlaying: false };
let dragOver: { channelIndex: number; rowIndex: number } | null = null;
let preview: PatternPreviewSnapshot | null = null;
let lanes: TrackerLanesSnapshot | null = null;
const tween = new LayoutTween({ rowHeight: ui.rowHeight, layout });
let drawVersion = 0; // bumps whenever tween.current is rewritten, keys the scaled* memos
const layoutHold = new LayoutHold(); // new patterns wait for their channel layout
let dirty = true; // Dirty flag — skip GPU draws when nothing changed
/** The last frame drawn from live state: redrawn, dimming, while a channel-count change fades the old picture out. */
let lastPicture: TrackerRenderInput | null = null;
/** A canvas size or scale change that waits for the fade-out to end (it would distort the old picture). */
let pendingResize = false;
// Reusable playback object for render calls (avoids per-frame allocation)
const workerPlayback: { row: number; smoothOffset: number; patternIndex: number; isPlaying: boolean; channelRows?: number[] } = { row: 0, smoothOffset: 0, patternIndex: 0, isPlaying: false };

// ─── Boot heartbeat ─────────────────────────────────────────────────────────
// Posted the instant the worker module finishes loading (all imports — including
// the heavy TrackerGLRenderer/shader graph — resolved) and top-level executes.
// This proves the worker THREAD came up, independent of main-thread jank. The
// main-thread watchdog uses it to tell "worker never loaded" (real failure) from
// "worker alive but GL init is slow under startup contention" (false alarm).
(self as unknown as Worker).postMessage({ type: 'booting' } satisfies TrackerWorkerReply);

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = (e: MessageEvent<TrackerWorkerMsg>) => {
  frameLoop?.wake();
  const msg = e.data;

  switch (msg.type) {
    case 'init': {
      width   = msg.width;
      height  = msg.height;
      referenceHeight = msg.referenceHeight ?? msg.height;
      dpr     = msg.dpr;
      theme   = msg.theme;
      loadThemeFont(theme);
      ui      = msg.uiState;
      patterns = msg.patterns;
      currentPatternIndex = msg.currentPatternIndex;
      cursor   = msg.cursor;
      selection = msg.selection;
      layout   = msg.channelLayout;
      scale    = msg.scale ?? 1;
      reducedMotion = msg.reducedMotion ?? false;
      tween.retarget({ rowHeight: ui.rowHeight, layout }, performance.now(), true);
      drawVersion++;

      let glErr: unknown = null;
      try {
        renderer = new TrackerGLRenderer(msg.canvas, ui.trackerVisualBg);
        renderer.resize(width / scale, height / scale, dpr * scale, referenceHeight / scale);
        recoverLostContext(msg.canvas, () => {
          renderer = new TrackerGLRenderer(msg.canvas, ui.trackerVisualBg);
          renderer.resize(width / scale, height / scale, dpr * scale, referenceHeight / scale);
          dirty = true;
          frameLoop?.wake();
        });
      } catch (err) {
        glErr = err;
      }

      if (!renderer) {
        try {
          renderer = new TrackerCanvas2DRenderer(msg.canvas);
          renderer.resize(width / scale, height / scale, dpr * scale, referenceHeight / scale);
        } catch (c2dErr) {
          console.error('[TrackerWorker] Canvas2D init also failed:', c2dErr);
          (self as unknown as Worker).postMessage({
            type: 'error',
            message: `Renderer init failed — WebGL2: ${String(glErr)}; Canvas2D: ${String(c2dErr)}`,
          } satisfies TrackerWorkerReply);
          (self as unknown as Worker).postMessage({ type: 'webgl-unsupported' } satisfies TrackerWorkerReply);
          return;
        }
      }

      startRAF();
      (self as unknown as Worker).postMessage({ type: 'ready' } satisfies TrackerWorkerReply);
      break;
    }

    case 'cover':
      tween.setCovered(msg.covered);
      drawVersion++;
      dirty = true;
      break;

    case 'patterns':
      if (msg.patterns) patterns = msg.patterns;
      currentPatternIndex = msg.currentPatternIndex;
      layoutHold.patterns(msg.awaitLayout, performance.now());
      dirty = true;
      break;

    case 'scroll':
      scrollX = msg.x;
      dirty = true;
      break;

    case 'cursor':
      cursor = msg.cursor;
      if (msg.referenceH !== undefined && msg.referenceH !== referenceHeight) {
        referenceHeight = msg.referenceH;
        renderer?.setReferenceHeight(referenceHeight / scale);
      }
      dirty = true;
      break;

    case 'selection':
      selection = msg.selection;
      dirty = true;
      break;

    case 'playback': {
      playback = {
        row: msg.row,
        smoothOffset: msg.smoothOffset,
        patternIndex: msg.patternIndex,
        isPlaying: msg.isPlaying,
        channelRows: msg.channelRows,
      };
      dirty = true;
      break;
    }

    case 'layout': {
      // A new canvas size means the editor's box is moving (a side panel
      // sliding, a window drag): the box is the animation, and a tween
      // restarted on every frame of it would trail the box. The grid follows
      // the size 1:1; only a channel-count change keeps its fade.
      const sizeChanged = msg.w !== width || msg.h !== height || msg.referenceH !== referenceHeight;
      if (sizeChanged || msg.dpr !== dpr || msg.scale !== scale) {
        width = msg.w; height = msg.h; referenceHeight = msg.referenceH; dpr = msg.dpr; scale = msg.scale;
        pendingResize = true;
      }
      ui = msg.uiState;
      const sameChannels = msg.channelLayout.offsets.length === layout.offsets.length;
      layout = msg.channelLayout;
      layoutHold.layout();
      tween.retarget({ rowHeight: ui.rowHeight, layout }, performance.now(), reducedMotion || !renderer || (sizeChanged && sameChannels));
      applyPendingResize();
      drawVersion++;
      dirty = true;
      break;
    }

    case 'theme':
      theme = msg.theme;
      loadThemeFont(theme);
      dirty = true;
      break;

    case 'dragOver':
      dragOver = msg.cell;
      dirty = true;
      break;

    case 'previewCells':
      preview = msg.preview;
      dirty = true;
      break;

    case 'lanes':
      lanes = msg.lanes;
      dirty = true;
      break;

    case 'hitTest': {
      const result = hitTest(msg.relX, msg.relY);
      if (result) {
        const reply: TrackerWorkerReply = {
          type: 'hitTestResult',
          id: msg.id,
          row: result.row,
          channel: result.channel,
          columnType: result.columnType,
        };
        (self as unknown as Worker).postMessage(reply);
      } else {
        const reply: TrackerWorkerReply = { type: 'hitTestMiss', id: msg.id };
        (self as unknown as Worker).postMessage(reply);
      }
      break;
    }
  }
};

// ─── RAF loop ─────────────────────────────────────────────────────────────────

let frameLoop: ReturnType<typeof createWorkerFrameLoop> | null = null;

function startRAF(): void {
  frameLoop ??= createWorkerFrameLoop(() => {
    // During playback, always render (smooth scrolling needs continuous updates)
    if (playback.isPlaying) dirty = true;
    if (tween.active && tween.sample(performance.now())) { drawVersion++; dirty = true; }
    applyPendingResize();

    // Only call renderFrame if dirty (skip GPU calls when nothing changed).
    // The fade-out redraws the last frame, so it never waits for a layout.
    if (dirty && (tween.fadingOut || layoutHold.canDraw(performance.now()))) {
      renderFrame();
    }
    return playback.isPlaying || tween.active || pendingResize || dirty;
  });
  frameLoop.wake();
}

function applyPendingResize(): void {
  if (!pendingResize || tween.fadingOut) return;
  pendingResize = false;
  renderer?.resize(width / scale, height / scale, dpr * scale, referenceHeight / scale);
}

function loadThemeFont(t: ThemeSnapshot | null): void {
  loadThemeFonts(t, () => {
    if (renderer && 'refreshFont' in renderer) renderer.refreshFont();
    dirty = true;
    // A font load is no message: wake the idle loop, or the fallback-font frame stays up until play.
    frameLoop?.wake();
  });
}

/** CSS size and theme of the last drawn frame (a look change can keep the grid background and move the chrome), reported to the main thread (see the 'drawn' reply). */
let drawnW = -1;
let drawnH = -1;
let drawnTheme: ThemeSnapshot | null = null;

function renderFrame(): void {
  if (!renderer || !theme) return;
  dirty = false;

  if (tween.fadingOut) {
    // workerPlayback is only written below, so the stored frame's playback is still the frozen one.
    if (lastPicture && renderer.render({ ...lastPicture, fade: tween.fade }) === false) dirty = true;
    return;
  }

  // Use smoothOffset directly from main thread
  // Main thread has accurate replayer state, no need to recompute
  const smoothOffset = playback.smoothOffset;

  // Reuse workerPlayback object to avoid per-frame allocation
  workerPlayback.row = playback.row;
  workerPlayback.smoothOffset = smoothOffset / scale;
  workerPlayback.patternIndex = playback.patternIndex;
  workerPlayback.isPlaying = playback.isPlaying;
  workerPlayback.channelRows = playback.channelRows;

  lastPicture = {
    patterns,
    currentPatternIndex,
    scrollX: scrollX / scale,
    cursor,
    selection,
    playback: workerPlayback,
    theme: themeAtScale(theme, dpr * scale),
    ui: scaledUi(),
    layout: scaledLayout(),
    dragOver,
    preview,
    lanes,
    fade: tween.fade,
  };
  if (renderer.render(lastPicture) === false) { // GPU still busy with earlier frames
    dirty = true;
    return;
  }
  if (width !== drawnW || height !== drawnH || theme !== drawnTheme) {
    drawnW = width; drawnH = height; drawnTheme = theme;
    (self as unknown as Worker).postMessage({ type: 'drawn', w: width, h: height, bg: theme.bg } satisfies TrackerWorkerReply);
  }
}

// ─── Pattern scale ────────────────────────────────────────────────────────────
// The main thread speaks canvas px; the renderer draws at scale 1 into a canvas
// 1/scale as large, so px quantities it receives are divided by scale here.

let scaledLayoutAtVersion = -1;
let scaledLayoutAt = 1;
let scaledLayoutOut: ChannelLayoutSnapshot = layout;
function scaledLayout(): ChannelLayoutSnapshot {
  const src = tween.current.layout;
  if (scale === 1 && !tween.active) return src;
  if (scaledLayoutAtVersion !== drawVersion || scaledLayoutAt !== scale) {
    scaledLayoutAtVersion = drawVersion;
    scaledLayoutAt = scale;
    scaledLayoutOut = {
      ...src,
      offsets: src.offsets.map(v => v / scale),
      widths: src.widths.map(v => v / scale),
      totalWidth: src.totalWidth / scale,
    };
  }
  return scaledLayoutOut;
}

let scaledUiAtVersion = -1;
let scaledUiAt = 1;
let scaledUiOut: UIStateSnapshot = ui;
function scaledUi(): UIStateSnapshot {
  const rowHeight = tween.current.rowHeight;
  if (scale === 1 && !tween.active && rowHeight === ui.rowHeight) return ui;
  if (scaledUiAtVersion !== drawVersion || scaledUiAt !== scale) {
    scaledUiAtVersion = drawVersion;
    scaledUiAt = scale;
    scaledUiOut = { ...ui, rowHeight: rowHeight / scale };
  }
  return scaledUiOut;
}

// ─── Hit testing (worker → main) ──────────────────────────────────────────────

/**
 * Compute which cell was clicked from coordinates relative to the container.
 * scrollX is applied here since the worker owns it.
 */
function hitTest(
  relX: number,
  relY: number,
): { row: number; channel: number; columnType: string } | null {
  const adjX = relX + scrollX;

  const pattern = patterns[currentPatternIndex];
  if (!pattern) return null;

  const baseRowH = theme?.font?.rowPx ?? ROW_HEIGHT;
  const centerLineTop = editRowTop(height, baseRowH, referenceHeight);
  const rowOffset = Math.floor((relY - centerLineTop) / baseRowH);
  const row = (playback.isPlaying ? playback.row : cursor.rowIndex) + rowOffset;
  const rowIndex = Math.max(0, Math.min(row, pattern.length - 1));

  let channelIndex = 0;
  let localX = -1;
  let found = false;

  for (let ch = 0; ch < layout.offsets.length; ch++) {
    const off = layout.offsets[ch];
    const w   = layout.widths[ch];
    if (adjX >= off && adjX < off + w) {
      channelIndex = ch;
      localX = adjX - off - 8;
      found = true;
      break;
    }
  }

  if (!found) {
    if (adjX < (layout.offsets[0] ?? LINE_NUMBER_WIDTH)) { // the gutter widens with the row-number digits
      channelIndex = 0;
      localX = -1;
    } else {
      return null;
    }
  }

  const noteWidth = CHAR_WIDTH * 3 + 4;
  let columnType = 'note';

  if (localX >= noteWidth + 4) {
    const xInParams = localX - (noteWidth + 8);
    const cell = pattern.channels[channelIndex]?.rows[0];
    const hasAcid = hasTd3FlagColumns(cell);

    if (xInParams < CHAR_WIDTH * 2 + 4) columnType = 'instrument';
    else if (xInParams < CHAR_WIDTH * 4 + 8) columnType = 'volume';
    else if (xInParams < CHAR_WIDTH * 7 + 12) columnType = 'effTyp';
    else if (xInParams < CHAR_WIDTH * 10 + 16) columnType = 'effTyp2';
    else if (hasAcid && xInParams < CHAR_WIDTH * 10 + 16 + td3FlagBlockWidth(CHAR_WIDTH)) {
      columnType = td3FlagColumnAt(xInParams - (CHAR_WIDTH * 10 + 16), CHAR_WIDTH);
    } else {
      columnType = 'probability';
    }
  }

  return { row: rowIndex, channel: channelIndex, columnType };
}

// Export hitTest for potential direct use
export { hitTest };
