/**
 * ReadOnly Pattern Render Worker — OffscreenCanvas rendering for DJ decks (WebGL2, else Canvas2D)
 *
 * Simplified version of tracker-render.worker.ts:
 *   - No cursor, no selection, no editing
 *   - Layout is provided by the main thread (equal-width channels)
 *   - Accepts pattern and playback state only
 */

import { BASE_ROW_HEIGHT } from '../lib/tracker/editRowAnchor';
import type {
  PatternSnapshot,
  ThemeSnapshot,
  ChannelLayoutSnapshot,
} from '../engine/renderer/worker-types';
import { createWorkerFrameLoop } from './workerFrameLoop';
import { startPatternRenderer, type PatternRenderer } from './patternRenderer';
import { loadThemeFonts, themeAtScale } from './themeFont';

// ─── Worker message types ─────────────────────────────────────────────────────

interface InitMsg {
  type: 'init';
  canvas: OffscreenCanvas;
  dpr: number;
  scale: number;
  width: number;
  height: number;
  theme: ThemeSnapshot;
  pattern: PatternSnapshot | null;
  currentRow: number;
  numChannels: number;
  isPlaying: boolean;
  layout: ChannelLayoutSnapshot;
  /** False when the song's format has no volume column. */
  showVolume: boolean;
}

interface PatternMsg {
  type: 'pattern';
  pattern: PatternSnapshot | null;
  numChannels: number;
  layout: ChannelLayoutSnapshot;
  showVolume: boolean;
}

interface PlaybackMsg {
  type: 'playback';
  currentRow: number;
  isPlaying: boolean;
}

interface ResizeMsg {
  type: 'resize';
  w: number;
  h: number;
  dpr: number;
  scale: number;
}

/** The fresh canvas 'need-canvas' asked for (patternRenderer.ts). */
interface CanvasMsg {
  type: 'canvas';
  canvas: OffscreenCanvas;
}

type WorkerMsg = InitMsg | CanvasMsg | PatternMsg | PlaybackMsg | ResizeMsg;

// ─── Worker state ─────────────────────────────────────────────────────────────

let renderer: PatternRenderer | null = null;
let giveCanvas: ((canvas: OffscreenCanvas) => void) | null = null;

let pattern: PatternSnapshot | null = null;
let currentRow = 0;
let isPlaying = false;
let showVolume = true;
let layout: ChannelLayoutSnapshot = { offsets: [], widths: [], totalWidth: 0 };

const DEFAULT_THEME: ThemeSnapshot = {
  accent: '#00e5ff',
  accentSecondary: '#7c3aed',
  accentGlow: 'rgba(0,229,255,0.08)',
  rowCurrent: '#1a2a25',
  bg: '#0a0a0b',
  rowNormal: '#0d0d0e',
  rowHighlight: '#111113',
  rowSecondaryHighlight: 'rgba(96,165,250,0.2)',
  border: '#252530',
  trackerBorder: '#252530',
  textNote: '#909090',
  textNoteActive: '#ffffff',
  textMuted: '#505050',
  textInstrument: '#4ade80',
  textVolume: '#60a5fa',
  textEffect: '#f97316',
  lineNumber: '#707070',
  lineNumberHighlight: '#f97316',
  selection: 'rgba(59,130,246,0.3)',
  bookmark: '#f59e0b',
};

let theme: ThemeSnapshot = DEFAULT_THEME;
let dirty = true;
let width = 0;
let height = 0;
let deviceScale = 1; // dpr times layout scale, as the main thread sends it; picks the font face

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = (e: MessageEvent<WorkerMsg>) => {
  frameLoop?.wake();
  const msg = e.data;

  switch (msg.type) {
    case 'init': {
      theme      = msg.theme;
      pattern    = msg.pattern;
      currentRow = msg.currentRow;
      isPlaying  = msg.isPlaying;
      layout     = msg.layout;
      showVolume = msg.showVolume;
      deviceScale = msg.dpr;
      width = msg.width; height = msg.height;
      giveCanvas = startPatternRenderer(msg.canvas, {
        install: (r) => {
          renderer = r;
          r.resize(width, height, deviceScale);
          dirty = true;
          startRAF();
        },
        fail: (message) => { renderer = null; console.error('[ReadOnlyPatternWorker]', message); },
      });
      // Bitmap grid font: a worker cannot see document fonts (same as tracker-render.worker).
      // The face loads after the loop may have gone idle: wake it, or the fallback-font frame stays up.
      loadThemeFonts(theme, () => { if (renderer && 'refreshFont' in renderer) renderer.refreshFont(); dirty = true; frameLoop?.wake(); });
      (self as unknown as Worker).postMessage({ type: 'ready' });
      break;
    }
    case 'canvas':
      giveCanvas?.(msg.canvas);
      break;
    case 'pattern':
      pattern = msg.pattern;
      layout  = msg.layout;
      showVolume = msg.showVolume;
      dirty = true;
      break;
    case 'playback':
      currentRow = msg.currentRow;
      isPlaying  = msg.isPlaying;
      dirty = true;
      break;
    case 'resize':
      renderer?.resize(msg.w, msg.h, msg.dpr);
      deviceScale = msg.dpr;
      width = msg.w; height = msg.h;
      dirty = true;
      break;
  }
};

// ─── RAF loop ─────────────────────────────────────────────────────────────────

let frameLoop: ReturnType<typeof createWorkerFrameLoop> | null = null;

function startRAF(): void {
  frameLoop ??= createWorkerFrameLoop(() => {
    renderFrame();
    return renderer !== null && (isPlaying || dirty);
  });
  frameLoop.wake();
}

function renderFrame(): void {
  // While playing, draw every frame: the note-glow fade runs on real time between row messages.
  if (!renderer || (!dirty && !isPlaying)) return;
  dirty = false;
  const patterns = pattern ? [pattern] : [];
  const drawn = renderer.render({
    patterns,
    currentPatternIndex: 0,
    scrollX: 0,
    cursor:    { rowIndex: currentRow, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    selection: null,
    playback:  { row: currentRow, smoothOffset: 0, patternIndex: 0, isPlaying },
    theme: themeAtScale(theme, deviceScale),
    ui: {
      useHex: true,
      blankEmpty: false,
      showGhostPatterns: false,
      columnVisibility: { flag1: false, flag2: false, flag3: false, flag4: false, probability: false, volume: showVolume },
      trackerVisualBg: false,
      recordMode: false,
      rowHeight: theme.font?.rowPx ?? BASE_ROW_HEIGHT,
      rowHighlightInterval: 4,
      rowSecondaryHighlightInterval: 16,
      showBeatLabels: false,
      noteDisplayOffset: 0,
      bookmarks: [],
    },
    layout,
    dragOver: null,
  });
  if (drawn === false) dirty = true; // GPU still busy with earlier frames
}
