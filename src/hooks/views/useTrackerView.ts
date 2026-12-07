// src/hooks/views/useTrackerView.ts
/**
 * useTrackerView — Logic hook for TrackerView.
 *
 * Holds: keyboard hooks, view-mode state, editor mode, MusicLine export.
 *
 * Kept in the view itself: dialog states, keyboard shortcut handlers, mobile
 * layout, pop-out.
 */

import { useCallback } from 'react';
import { useTrackerStore, useInstrumentStore, useUIStore, useFormatStore } from '@stores';
import { useCursorStore } from '@stores/useCursorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useProjectStore } from '@stores/useProjectStore';
import { useTrackerInput } from '@hooks/tracker/useTrackerInput';
import { useBlockOperations } from '@hooks/tracker/BlockOperations';
import { exportMusicLineFile } from '@lib/export/MusicLineExporter';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { trackerViewFits } from '@lib/formats/songCapabilities';

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useTrackerView() {
  // ── Keyboard hooks — attach window event listeners; no DOM rendered ───────
  useTrackerInput();
  const blockOps = useBlockOperations();

  // ── View mode ─────────────────────────────────────────────────────────────
  const storedViewMode = useUIStore((s) => s.trackerViewMode);
  // A sub-view the song format cannot use falls back to Tracker; the stored choice returns with the next grid song.
  const caps = useSongCapabilities();
  const viewMode = trackerViewFits(caps, storedViewMode) ? storedViewMode : 'tracker';
  const rawSetViewMode = useUIStore((s) => s.setTrackerViewMode);

  // ── Grid channel ──────────────────────────────────────────────────────────
  const gridChannelIndex = useUIStore((s) => s.gridChannelIndex);
  const setGridChannelIndex = useUIStore((s) => s.setGridChannelIndex);

  // When switching to grid mode, auto-sync grid channel to cursor position
  const setViewMode = useCallback((mode: typeof viewMode) => {
    if (mode === 'grid') {
      const cursorCh = useCursorStore.getState().cursor.channelIndex;
      setGridChannelIndex(cursorCh);
    }
    rawSetViewMode(mode);
  }, [rawSetViewMode, setGridChannelIndex]);

  // ── Editor mode ───────────────────────────────────────────────────────────
  const editorMode = useFormatStore((s) => s.editorMode);

  // ── MusicLine export ──────────────────────────────────────────────────────
  const handleExportML = useCallback(() => {
    const s = useTrackerStore.getState();
    const t = useTransportStore.getState();
    const f = useFormatStore.getState();
    const song: TrackerSong = {
      name: useProjectStore.getState().metadata.name || 'MusicLine Song',
      format: 'ML',
      patterns: s.patterns,
      instruments: useInstrumentStore.getState().instruments,
      songPositions: s.patternOrder,
      songLength: s.patternOrder.length,
      restartPosition: 0,
      numChannels: s.patterns[0]?.channels.length ?? 4,
      initialSpeed: t.speed,
      initialBPM: t.bpm,
      channelTrackTables: f.channelTrackTables ?? undefined,
      channelTrackTransposes: f.channelTrackTransposes ?? undefined,
      channelSpeeds: f.channelSpeeds ?? undefined,
      channelGrooves: f.channelGrooves ?? undefined,
      // source bytes: export patches the loaded file instead of rebuilding it
      musiclineFileData: f.musiclineFileData ?? undefined,
      uadeVariableLayout: f.uadeVariableLayout ?? undefined,
    };
    const data = exportMusicLineFile(song);
    const blob = new Blob([data.buffer as ArrayBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${song.name.replace(/[^a-zA-Z0-9_\-]/g, '_')}.ml`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, []);

  return {
    // View mode
    viewMode,
    setViewMode,
    // Grid channel
    gridChannelIndex,
    setGridChannelIndex,
    // Editor mode
    editorMode,
    // Block operations — DOM view uses the return value for AdvancedEditModal
    blockOps,
    // Handlers
    handleExportML,
  };
}
