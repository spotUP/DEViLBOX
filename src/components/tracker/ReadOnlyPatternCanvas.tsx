/**
 * ReadOnlyPatternCanvas — OffscreenCanvas pattern display (read-only)
 *
 * Renders via readonly-pattern.worker.ts on a background thread.
 * Accepts pattern data as props — no Zustand store reads.
 * Used in DJ deck views where data comes from per-deck engines.
 */

import { isChannelVisible } from '@/lib/tracker/visibleChannels';
import { effectCellWidth, type EffectNotation } from '@/lib/tracker/effectNotation';
import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import type { Pattern } from '@/types';
import { OffscreenBridge, swapWorkerCanvas } from '@engine/renderer/OffscreenBridge';
import type {
  PatternSnapshot,
  ChannelSnapshot,
  CellSnapshot,
  ThemeSnapshot,
  ChannelLayoutSnapshot,
} from '@engine/renderer/worker-types';
import { useThemeStore } from '@stores';
import { gridRowUnits } from '@stores/formatTheme';
import { gridThemeSnapshot } from '@hooks/useInstrumentCategoryColor';
import { useSettingsStore } from '@stores/useSettingsStore';
import { fitAndStretchChannelWidths } from './channelLayout';
import { ChannelVUMeters, type ChannelMeterFeed } from './ChannelVUMeters';
import { BASE_ROW_HEIGHT, editRowBand } from '@/lib/tracker/editRowAnchor';
import { formatColumnVisibility, formatEffectColumns, type SongCapabilities } from '@/lib/formats/songCapabilities';
import ReadOnlyWorkerFactory from '@/workers/readonly-pattern.worker.ts?worker';

const LINE_NUMBER_WIDTH = 40;
const CHAR_WIDTH = 10;


// Worker message types
interface ReadOnlyInitMsg {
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
  showVolume: boolean;
}

interface ReadOnlyPatternMsg {
  type: 'pattern';
  pattern: PatternSnapshot | null;
  numChannels: number;
  layout: ChannelLayoutSnapshot;
  showVolume: boolean;
}

interface ReadOnlyPlaybackMsg {
  type: 'playback';
  currentRow: number;
  isPlaying: boolean;
}

interface ReadOnlyResizeMsg {
  type: 'resize';
  w: number;
  h: number;
  dpr: number;
  scale: number;
}

/** The fresh canvas a 'need-canvas' reply asked for. */
interface ReadOnlyCanvasMsg {
  type: 'canvas';
  canvas: OffscreenCanvas;
}

type ReadOnlyWorkerMsg =
  | ReadOnlyCanvasMsg
  | ReadOnlyInitMsg
  | ReadOnlyPatternMsg
  | ReadOnlyPlaybackMsg
  | ReadOnlyResizeMsg;

// ─── Component ───────────────────────────────────────────────────────────────

interface ReadOnlyPatternCanvasProps {
  /** Pattern data to render */
  pattern: Pattern | null;
  /** Currently active row (highlighted center line) */
  currentRow: number;
  /** Number of channels */
  numChannels: number;
  /** Whether the deck is actively playing (enables active-row note flash) */
  isPlaying?: boolean;
  /** Optional height override (default: fills parent) */
  height?: number;
  /** Which channels are shown (visibleChannels.ts); a hidden channel is width 0. All shown when absent. */
  channelMask?: readonly boolean[];
  /** Per-channel VU meters over the columns, metered from this source (a DJ deck's channel scopes). */
  vuFeed?: ChannelMeterFeed;
  /** Row number shown per row of `pattern` (a DJ deck's joined pattern, endlessPattern.ts); the row index when absent. */
  rowNumbers?: readonly number[];
  /** Capabilities of the song drawn, from its own format (a DJ deck: songCapabilitiesOf). Columns the format lacks are not drawn; absent = every column. */
  caps?: Pick<SongCapabilities, 'ui' | 'limits'>;
  /** Fit the shown channels to the width whatever the deck setting says (the share review). The deck setting when absent. */
  fit?: boolean;
  /**
   * Cells marked over the grid (the share review's changes). A change has a bar on its left edge, a
   * clash a bar on both edges in another colour, so the two differ in shape as well as in colour.
   */
  marks?: readonly PatternMark[];
}

export interface PatternMark { row: number; channel: number; clash: boolean }

export const ReadOnlyPatternCanvas: React.FC<ReadOnlyPatternCanvasProps> = React.memo(({
  pattern,
  currentRow,
  numChannels,
  isPlaying = false,
  height: heightProp,
  vuFeed,
  channelMask,
  rowNumbers,
  caps,
  fit,
  marks,
}) => {
  // Mutable ref — set imperatively when canvas is created in useEffect
  const canvasRef    = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const bridgeRef    = useRef<OffscreenBridge<ReadOnlyWorkerMsg, { type: string }> | null>(null);
  const [dimensions, setDimensions] = useState({ width: 400, height: heightProp ?? 300 });

  const getCurrentTheme = useThemeStore((s) => s.getCurrentTheme);

  // ── Snapshot helpers ─────────────────────────────────────────────────────

  const snapshotTheme = useCallback((): ThemeSnapshot => gridThemeSnapshot(getCurrentTheme()), [getCurrentTheme]);

  const snapshotPattern = useCallback((p: Pattern | null, nc: number, rn?: readonly number[]): PatternSnapshot | null => {
    if (!p) return null;
    return {
      id:       p.id,
      length:   p.length,
      rowNumbers: rn ? [...rn] : undefined,
      channels: p.channels.slice(0, nc).map((ch): ChannelSnapshot => ({
        id:         ch.id,
        effectCols: formatEffectColumns(ch.channelMeta?.effectCols, capsRef.current?.ui ?? null),
        effectNotation: ch.channelMeta?.effectNotation,
        volumeHex: ch.channelMeta?.volumeHex,
        instrumentDigits: ch.channelMeta?.instrumentDigits,
        color:      ch.color ?? undefined,
        rows: ch.rows.map((cell): CellSnapshot => ({
          note:       cell.note ?? 0,
          instrument: cell.instrument ?? 0,
          volume:     cell.volume ?? 0,
          effTyp:     cell.effTyp ?? 0,
          eff:        cell.eff ?? 0,
          effTyp2:    cell.effTyp2 ?? 0,
          eff2:       cell.eff2 ?? 0,
        })),
      })),
    };
  }, []);

  // Fit all channels (deck setting): the pattern is drawn at `scale` so every
  // channel is on screen. The layout is in canvas (CSS) px for the DOM; the
  // worker draws at scale 1 into a canvas 1/scale as large, so it gets
  // `toWorker`'s layout and resize (px / scale, dpr * scale).
  const fitDeck = useSettingsStore((s) => s.fitAllChannelsDeck) || fit === true;
  const fitDeckRef = useRef(fitDeck);
  fitDeckRef.current = fitDeck;
  const baseRowHeight = useThemeStore((s) => gridRowUnits(s.getCurrentTheme().layers?.font) ?? BASE_ROW_HEIGHT); // as the worker draws it

  const maskRef = useRef(channelMask);
  maskRef.current = channelMask;
  const maskKey = channelMask ? channelMask.map((v) => (v ? '1' : '0')).join('') : '';

  // Each channel's effect notation (Furnace songs draw 4-char effects): read through a ref like the mask.
  const notationsRef = useRef<readonly (EffectNotation | undefined)[]>([]);
  notationsRef.current = pattern?.channels.map((ch) => ch.channelMeta?.effectNotation) ?? [];
  const instDigitsRef = useRef<readonly number[]>([]);
  instDigitsRef.current = pattern?.channels.map((ch) => ch.channelMeta?.instrumentDigits ?? 2) ?? [];
  const notationKey = `${notationsRef.current.join(',')}:${instDigitsRef.current.join(',')}`;

  // Columns the drawn song's format stores (volume, effect count per channel): read through a ref like the mask.
  const capsRef = useRef(caps);
  capsRef.current = caps;
  const showVolume = !caps || formatColumnVisibility({ volume: true, effect2: true, pan: true }, caps).volume;
  const effColsRef = useRef<readonly number[]>([]);
  effColsRef.current = pattern?.channels.map((ch) => Math.min(2, formatEffectColumns(ch.channelMeta?.effectCols, caps?.ui ?? null))) ?? [];
  const showVolumeRef = useRef(showVolume);
  showVolumeRef.current = showVolume;
  const columnsKey = `${showVolume}:${effColsRef.current.join(',')}`;

  const buildLayout = useCallback((w: number, nc: number): ChannelLayoutSnapshot & { scale: number } => {
    const noteWidth   = CHAR_WIDTH * 3 + 4;
    const contentWidth = (i: number) =>
      noteWidth + 4 + (showVolumeRef.current ? CHAR_WIDTH * 4 + 8 : CHAR_WIDTH * 2 + 4)
      + CHAR_WIDTH * ((instDigitsRef.current[i] ?? 2) - 2)
      + (effColsRef.current[i] ?? 2) * effectCellWidth(CHAR_WIDTH, notationsRef.current[i]);
    const minWidths   = Array.from({ length: nc }, (_, i) => (isChannelVisible(maskRef.current, i) ? contentWidth(i) + 16 : 0));
    // No readable-text floor (last argument 0): this view cannot scroll sideways, so the floor would cut channels off.
    const fitted      = fitAndStretchChannelWidths(minWidths, LINE_NUMBER_WIDTH, w, fitDeckRef.current, 1, 1, [], 0);
    const offsets: number[] = [];
    let x = fitted.leftEdge;
    for (const cw of fitted.widths) { offsets.push(x); x += cw; }
    return { offsets, widths: fitted.widths, totalWidth: x - fitted.leftEdge, scale: fitted.scale };
  }, []);

  const toWorker = useCallback((l: ChannelLayoutSnapshot & { scale: number }): ChannelLayoutSnapshot => ({
    offsets: l.offsets.map((v) => v / l.scale),
    widths: l.widths.map((v) => v / l.scale),
    totalWidth: l.totalWidth / l.scale,
  }), []);

  // ── Bridge initialisation ────────────────────────────────────────────────
  // Canvas is created imperatively so React StrictMode's double-invoke doesn't
  // reuse the same element after transferControlToOffscreen() has been called.

  useEffect(() => {
    const container = containerRef.current;
    // Skip on iOS — WebGL2 on OffscreenCanvas in Worker hangs
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    if (!container || isIOS || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return;

    // Fresh canvas element every time — safe to transfer control
    let canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    container.appendChild(canvas);
    canvasRef.current = canvas;

    const bridge = new OffscreenBridge<ReadOnlyWorkerMsg, { type: string }>(
      ReadOnlyWorkerFactory,
      { onMessage: (msg) => { if (msg.type === 'need-canvas') canvas = canvasRef.current = swapWorkerCanvas(canvas, bridge); } },
    );
    bridgeRef.current = bridge;

    const dpr = window.devicePixelRatio || 1;
    const w   = Math.max(1, container.clientWidth);
    const h   = Math.max(1, heightProp ?? container.clientHeight);
    const offscreen = canvas.transferControlToOffscreen();
    const initLayout = buildLayout(w, numChannels);

    bridge.post(
      {
        type:       'init',
        canvas:     offscreen,
        dpr:        dpr * initLayout.scale,
        scale:      initLayout.scale,
        width:      w / initLayout.scale,
        height:     h / initLayout.scale,
        theme:      snapshotTheme(),
        pattern:    snapshotPattern(pattern, numChannels, rowNumbers),
        currentRow,
        numChannels,
        isPlaying,
        layout:     toWorker(initLayout),
        showVolume: showVolumeRef.current,
      },
      [offscreen],
    );

    return () => {
      bridge.dispose();
      bridgeRef.current = null;
      canvas.remove();
      canvasRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // only on mount

  // ── Observe container size ────────────────────────────────────────────────

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      const h = heightProp ?? Math.floor(entry.contentRect.height);
      if (w > 0 && h > 0) {
        setDimensions({ width: w, height: h });
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [heightProp]);

  const layoutNow = useMemo(
    () => buildLayout(dimensions.width, numChannels),
    // fitDeck, the mask and the effect notations are read through refs inside buildLayout; they are dependencies here so a change relays out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildLayout, dimensions.width, numChannels, fitDeck, maskKey, notationKey, columnsKey],
  );

  // The worker owns the canvas size: tell it the canvas at the fitted scale.
  useEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    const sc = layoutNow.scale;
    bridgeRef.current?.post({ type: 'resize', w: dimensions.width / sc, h: dimensions.height / sc, dpr: dpr * sc, scale: sc });
  }, [dimensions.width, dimensions.height, layoutNow.scale]);

  // ── Forward pattern / layout changes ─────────────────────────────────────

  useEffect(() => {
    bridgeRef.current?.post({
      type:       'pattern',
      pattern:    snapshotPattern(pattern, numChannels, rowNumbers),
      numChannels,
      layout:     toWorker(layoutNow),
      showVolume,
    });
  }, [pattern, rowNumbers, numChannels, layoutNow, snapshotPattern, toWorker, showVolume]);

  // ── Forward playback state ────────────────────────────────────────────────

  useEffect(() => {
    bridgeRef.current?.post({ type: 'playback', currentRow, isPlaying });
  }, [currentRow, isPlaying]);

  const vuLayout = vuFeed ? layoutNow : null;
  const rowPx = baseRowHeight * layoutNow.scale;
  const markTop = editRowBand(dimensions.height, rowPx, dimensions.height, layoutNow.scale).top;

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full"
      style={heightProp ? { height: heightProp } : undefined}
    >
      {marks?.map((m) => {
        const top = markTop + (m.row - currentRow) * rowPx;
        const width = layoutNow.widths[m.channel] ?? 0;
        if (width <= 0 || top + rowPx < 0 || top > dimensions.height) return null;
        const bar = `absolute top-0 bottom-0 w-[3px] ${m.clash ? 'bg-accent-warning' : 'bg-accent-success'}`;
        return (
          <div key={`${m.channel}:${m.row}`} className={`absolute pointer-events-none ${m.clash ? 'bg-accent-warning/20' : 'bg-accent-success/15'}`}
            style={{ top, height: rowPx, left: layoutNow.offsets[m.channel], width, zIndex: 1 }}>
            <span className={`${bar} left-0`} />
            {m.clash && <span className={`${bar} right-0`} />}
          </div>
        );
      })}
      {vuFeed && vuLayout && (
        // The tracker's meters (PatternEditorCanvas), over this view's columns and its centre row.
        <div className="absolute right-0 pointer-events-none overflow-hidden" style={{ top: 0, bottom: 0, left: layoutNow.offsets[0] ?? LINE_NUMBER_WIDTH, zIndex: 1 }}>
          <ChannelVUMeters
            channelOffsets={vuLayout.offsets}
            channelWidths={vuLayout.widths}
            editRowBand={editRowBand(dimensions.height, baseRowHeight * vuLayout.scale, dimensions.height, vuLayout.scale)}
            channelCount={numChannels}
            feed={vuFeed}
            scale={vuLayout.scale}
          />
        </div>
      )}
    </div>
  );
});

export default ReadOnlyPatternCanvas;
