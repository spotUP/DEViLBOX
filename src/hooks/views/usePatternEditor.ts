// src/hooks/views/usePatternEditor.ts
/**
 * usePatternEditor — Logic hook for PatternEditorCanvas, which renders the
 * pattern grid either as DOM or through the WebGL2 tracker renderer.
 *
 * The component keeps only its markup and its renderer.
 *
 * Held here:
 *  - TrackerStore slice (pattern, patterns, actions)
 *  - SettingsStore (showGhostPatterns), EditorStore (columnVisibility, recordMode)
 *  - channelMuted / channelSolo derived arrays
 *  - trackerScale (fit result or trackerZoom) → rowHeight + rowHeightRef
 *  - Cursor/selection refs (init from useCursorStore.getState())
 *  - Collaboration peer cursor/selection effects (subscribe + broadcast)
 *  - useBDAnimations
 *  - Channel layout useMemo (non-format mode path)
 *
 * Kept in the component: format mode state/refs, mobile gestures,
 * OffscreenBridge, DOM refs, showChannelNames, showAutomationLanes,
 * showMacroLanes, useInstrumentStore.
 */

import { mixBlockWidth } from '@/lib/tracker/mixColumns';
import { COLLAPSED_CHANNEL_PAD } from './automationLaneReserve';
import { CHANNEL_PAD } from '@components/tracker/channelLayout';
import { useRef, useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  useTrackerStore,
  useCursorStore,
  useEditorStore,
} from '@stores';
import { paneView, subscribePaneView, usePaneView, useSplitPatternStore, type PaneIndex } from '@stores/useSplitPatternStore';
import { useUIStore } from '@stores/useUIStore';
import { useThemeStore } from '@stores/useThemeStore';
import { gridRowUnits } from '@stores/formatTheme';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useCollaborationStore, getCollabClient } from '@stores/useCollaborationStore';
import { useBDAnimations } from '@hooks/tracker/useBDAnimations';
import type { CursorPosition, BlockSelection } from '@typedefs';
import { effectCellWidth, gridEffectColumns } from '@/lib/tracker/effectNotation';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { formatColumnVisibility } from '@lib/formats/songCapabilities';
import { td3FlagBlockWidth } from '@engine/td3Step';

// ─── Layout constants (must match PatternEditorCanvas) ───────────────────────
const CHAR_WIDTH = 10;
const LINE_NUMBER_WIDTH = 40;

// ─── Hook ─────────────────────────────────────────────────────────────────────

/** `pane`: which of two patterns side by side this grid shows; undefined shows the one editor. */
export function usePatternEditor(pane?: PaneIndex) {
  const currentPatternIndex = usePaneView(pane, (v) => v.patternIndex);
  // ── TrackerStore slice ────────────────────────────────────────────────────
  const {
    pattern,
    patterns,
    addChannel,
    toggleChannelMute,
    toggleChannelSolo,
    toggleChannelCollapse,
    setChannelColor,
    updateChannelName,
    setCell,
    copyTrack,
    cutTrack,
    pasteTrack,
  } = useTrackerStore(useShallow((s) => ({
    pattern: s.patterns[currentPatternIndex],
    patterns: s.patterns,
    addChannel: s.addChannel,
    toggleChannelMute: s.toggleChannelMute,
    toggleChannelSolo: s.toggleChannelSolo,
    toggleChannelCollapse: s.toggleChannelCollapse,
    setChannelColor: s.setChannelColor,
    updateChannelName: s.updateChannelName,
    setCell: s.setCell,
    copyTrack: s.copyTrack,
    cutTrack: s.cutTrack,
    pasteTrack: s.pasteTrack,
  })));

  // ── EditorStore ───────────────────────────────────────────────────────────
  const showGhostPatterns = useSettingsStore((s) => s.showGhostPatterns);
  // The user's toggles minus the columns the song's format lacks (songCapabilities).
  const storedColumnVisibility = useEditorStore((s) => s.columnVisibility);
  const caps = useSongCapabilities();
  const columnVisibility = useMemo(() => formatColumnVisibility(storedColumnVisibility, caps), [storedColumnVisibility, caps]);
  // A format load or column toggle can hide the column the cursor stands on: move it to a drawn one.
  useEffect(() => { useCursorStore.getState().snapCursorToShownColumn(); }, [columnVisibility]);
  const recordMode = useEditorStore((s) => s.recordMode);

  // ── Muted / solo arrays — separate useShallow to avoid infinite re-render ─
  // .map() always returns a new array; inside a combined useShallow object
  // Zustand compares by reference → always changed → infinite loop.
  const channelMuted = useTrackerStore(useShallow((s) =>
    (s.patterns[currentPatternIndex]?.channels ?? []).map((ch) => ch.muted)));
  const channelSolo = useTrackerStore(useShallow((s) =>
    (s.patterns[currentPatternIndex]?.channels ?? []).map((ch) => ch.solo)));

  // ── Transport ─────────────────────────────────────────────────────────────
  const isPlaying = useTransportStore((s) => s.isPlaying);

  // ── UI / display settings ─────────────────────────────────────────────────
  const trackerZoom = useUIStore((s) => s.trackerZoom);
  const trackWidthZoom = useUIStore((s) => s.trackWidthZoom);
  // Rows follow the scale the pattern is drawn at: the fit scale or the zoom (PatternEditorCanvas publishes it).
  const trackerScale = useUIStore((s) => s.trackerScale);
  const baseRowHeight = useThemeStore((s) => gridRowUnits(s.getCurrentTheme().layers?.font) ?? 24);
  const rowHeight = Math.round(baseRowHeight * trackerScale);

  // Ref-tracked row height for hot loops (avoids restarting effects on zoom change)
  const rowHeightRef = useRef(rowHeight);
  useEffect(() => { rowHeightRef.current = rowHeight; }, [rowHeight]);

  const trackerVisualBg = useSettingsStore((s) => s.trackerVisualBg);

  // ── Cursor / selection refs ───────────────────────────────────────────────
  // PERF: Keep in refs, updated via subscription — never React state.
  // Cursor changes are the hottest path (every keypress). React state would
  // cause 30-50 fps drops from excess reconciliation.
  const cursorRef = useRef<CursorPosition>(paneView(pane).cursor);
  const selectionRef = useRef<BlockSelection | null>(paneView(pane).selection);

  useEffect(() => {
    return subscribePaneView(() => {
      const view = paneView(pane);
      cursorRef.current = view.cursor;
      selectionRef.current = view.selection;
    });
  }, [pane]);

  // ── Collaboration — peer cursor/selection refs ────────────────────────────
  const peerCursorRef = useRef({ row: 0, channel: 0, active: false, patternIndex: -1 });
  const peerSelectionRef = useRef<{
    startChannel: number; endChannel: number;
    startRow: number; endRow: number;
    patternIndex: number;
  } | null>(null);

  useEffect(() => {
    const unsub = useCollaborationStore.subscribe((state) => {
      peerCursorRef.current = {
        row: state.peerCursorRow,
        channel: state.peerCursorChannel,
        active: state.status === 'connected' && state.listenMode === 'shared',
        patternIndex: state.peerPatternIndex,
      };
      peerSelectionRef.current = (state.status === 'connected' && state.listenMode === 'shared')
        ? state.peerSelection : null;
    });
    return unsub;
  }, []);

  // Broadcast local selection changes to peer
  useEffect(() => {
    const unsub = useCursorStore.subscribe((state, prev) => {
      if (state.selection === prev.selection) return;
      if (pane !== undefined && pane !== useSplitPatternStore.getState().active) return; // the active pane sends it
      if (useCollaborationStore.getState().status !== 'connected') return;
      const sel = state.selection;
      if (sel) {
        getCollabClient()?.send({
          type: 'peer_selection',
          patternIndex: useTrackerStore.getState().currentPatternIndex,
          startChannel: sel.startChannel, endChannel: sel.endChannel,
          startRow: sel.startRow, endRow: sel.endRow,
        });
      } else {
        getCollabClient()?.send({ type: 'peer_selection_clear' });
      }
    });
    return unsub;
  }, [pane]);

  // ── B/D Animations ────────────────────────────────────────────────────────
  const bdAnimations = useBDAnimations();

  // ── Channel layout ────────────────────────────────────────────────────────
  // Computes per-channel offsets and widths for the tracker grid.
  // NOTE: PatternEditorCanvas extends this with a format mode branch; that
  // branch is kept in the Canvas component.
  const { numChannels, channelOffsets, channelWidths, totalChannelsWidth } = useMemo(() => {
    if (!pattern) {
      return {
        numChannels: 0,
        channelOffsets: [] as number[],
        channelWidths: [] as number[],
        totalChannelsWidth: 0,
      };
    }

    const nc = pattern.channels.length;
    const zoomMultipliers = [0.6, 0.7, 0.85, 1.0, 1.2, 1.5, 1.8];
    const zoomFactor = zoomMultipliers[trackWidthZoom ?? 3] ?? 1.0;
    const noteWidth = Math.round((CHAR_WIDTH * 3 + 4) * zoomFactor);
    const showAcid = columnVisibility.flag1 || columnVisibility.flag2 || columnVisibility.flag3 || columnVisibility.flag4;
    const showProb = columnVisibility.probability;

    const offsets: number[] = [];
    const widths: number[] = [];
    let currentX = LINE_NUMBER_WIDTH;

    for (let ch = 0; ch < nc; ch++) {
      const channel = pattern.channels[ch];
      const isCollapsed = channel?.collapsed;
      const noteCols = channel?.channelMeta?.noteCols ?? 1;

      if (isCollapsed) {
        const cw = noteWidth + Math.round(COLLAPSED_CHANNEL_PAD * zoomFactor);
        offsets.push(currentX);
        widths.push(cw);
        currentX += cw;
      } else {
        const effectCols = gridEffectColumns(channel?.channelMeta) ?? 1;
        const effectWidth = Math.round(effectCols * effectCellWidth(CHAR_WIDTH, channel?.channelMeta?.effectNotation) * zoomFactor);
        // Extra note columns: each adds note(34) + inst(20) + vol(20) + gaps(12) = 86px
        const extraNoteColWidth = Math.round((noteCols - 1) * (noteWidth + CHAR_WIDTH * 4 + 12));
        const paramWidth = Math.round((CHAR_WIDTH * 4 + 8) * zoomFactor)
          - (columnVisibility.volume ? 0 : Math.round(noteCols * (CHAR_WIDTH * 2 + 4) * zoomFactor))
          + effectWidth
          + Math.round(noteCols * CHAR_WIDTH * ((channel?.channelMeta?.instrumentDigits ?? 2) - 2) * zoomFactor)
          + (showAcid ? Math.round(td3FlagBlockWidth(CHAR_WIDTH) * zoomFactor) : 0)
          + (showProb ? Math.round((CHAR_WIDTH * 2 + 4) * zoomFactor) : 0)
          + (channel?.rows[0]?.ornament !== undefined ? Math.round((CHAR_WIDTH + 4) * zoomFactor) : 0)
          + Math.round(mixBlockWidth(CHAR_WIDTH, columnVisibility) * zoomFactor);
        const chWidth = noteWidth + extraNoteColWidth + paramWidth + Math.round(CHANNEL_PAD * zoomFactor);
        offsets.push(currentX);
        widths.push(chWidth);
        currentX += chWidth;
      }
    }

    return {
      numChannels: nc,
      channelOffsets: offsets,
      channelWidths: widths,
      totalChannelsWidth: currentX - LINE_NUMBER_WIDTH,
    };
  }, [pattern, columnVisibility, trackWidthZoom]);

  // ─────────────────────────────────────────────────────────────────────────

  return {
    // TrackerStore
    pattern,
    patterns,
    currentPatternIndex,
    addChannel,
    toggleChannelMute,
    toggleChannelSolo,
    toggleChannelCollapse,
    setChannelColor,
    updateChannelName,
    setCell,
    copyTrack,
    cutTrack,
    pasteTrack,
    // EditorStore
    showGhostPatterns,
    columnVisibility,
    recordMode,
    // Channel state
    channelMuted,
    channelSolo,
    // Transport
    isPlaying,
    // UI / display
    trackerZoom,
    rowHeight,
    rowHeightRef,
    trackerVisualBg,
    // Cursor / selection refs
    cursorRef,
    selectionRef,
    // Collaboration refs
    peerCursorRef,
    peerSelectionRef,
    // B/D animations
    bdAnimations,
    // Channel layout
    numChannels,
    channelOffsets,
    channelWidths,
    totalChannelsWidth,
  };
}
