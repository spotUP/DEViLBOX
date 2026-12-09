// src/hooks/dialogs/useSIDInfoDialog.ts
/**
 * useSIDInfoDialog — Logic hook for SIDInfoModal.
 *
 * Both dialogs call this hook and keep only their renderer-specific markup.
 * All store subscriptions, local state, effects, and handlers live here.
 */

import { useState, useEffect, useCallback } from 'react';
import { useFormatStore } from '@stores';
import { useShallow } from 'zustand/react/shallow';
import { notify } from '@stores/useNotificationStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { SID_ENGINES } from '@engine/deepsid/DeepSIDEngineManager';
import type { SIDEngineType } from '@engine/deepsid/DeepSIDEngineManager';
import {
  fetchComposerProfile,
  fetchComposerTunes,
  fetchFileInfoByPath,
} from '@/lib/sid/composerApi';
import type {
  ComposerProfile as ComposerData,
  DeepSIDFileInfo,
  ComposerTune,
} from '@/lib/sid/composerApi';
import { downloadHVSCFile } from '@/lib/hvscApi';
import { openSong } from '@/lib/song/openSong';

// ─── Types ────────────────────────────────────────────────────────────────────

export type SIDTabId = 'profile' | 'scope' | 'stereo' | 'filter' | 'visuals' | 'stil' | 'player' | 'csdb' | 'gb64' | 'remix' | 'tags' | 'settings';

// ─── Constants ────────────────────────────────────────────────────────────────

export const SID_TABS: { id: SIDTabId; label: string }[] = [
  { id: 'profile', label: 'Profile' },
  { id: 'scope', label: 'Scope' },
  { id: 'stereo', label: 'Stereo' },
  { id: 'filter', label: 'Filter' },
  { id: 'visuals', label: 'Visuals' },
  { id: 'stil', label: 'STIL' },
  { id: 'player', label: 'Player' },
  { id: 'csdb', label: 'CSDb' },
  { id: 'gb64', label: 'GB64' },
  { id: 'remix', label: 'Remix' },
  { id: 'tags', label: 'Tags' },
  { id: 'settings', label: 'Settings' },
];

// ─── Hook ─────────────────────────────────────────────────────────────────────

interface UseSIDInfoDialogOptions {
  onClose: () => void;
}

/**
 * DeepSID composer profile + HVSC file info (STIL, tags, lengths) of the loaded
 * SID, shared by the inline SID info strip and the full SID info dialog.
 */
export function useSIDComposerInfo(author: string | undefined, title: string | undefined) {
  const [composer, setComposer] = useState<ComposerData | null>(null);
  const [composerLoading, setComposerLoading] = useState(false);
  const [fileInfo, setFileInfo] = useState<DeepSIDFileInfo | null>(null);

  useEffect(() => {
    setComposer(null);
    if (!author) return;
    let cancelled = false;
    setComposerLoading(true);
    fetchComposerProfile({ author })
      .then((result) => { if (!cancelled && result.found) setComposer(result); })
      .finally(() => { if (!cancelled) setComposerLoading(false); });
    return () => { cancelled = true; };
  }, [author]);

  useEffect(() => {
    setFileInfo(null);
    if (!composer?.fullname || !title) return;
    let cancelled = false;
    fetchFileInfoByPath(composer.fullname + '/' + title.replace(/\s+/g, '_') + '.sid')
      .then((info) => { if (!cancelled && info) setFileInfo(info); });
    return () => { cancelled = true; };
  }, [composer?.fullname, title]);

  return { composer, composerLoading, fileInfo };
}

export function useSIDInfoDialog({ onClose }: UseSIDInfoDialogOptions) {
  // ── Store subscriptions ────────────────────────────────────────────────────
  const { sidMetadata, setSidMetadata, songDBInfo } = useFormatStore(
    useShallow((state) => ({
      sidMetadata: state.sidMetadata,
      setSidMetadata: state.setSidMetadata,
      songDBInfo: state.songDBInfo,
    }))
  );

  const { composer, composerLoading, fileInfo } = useSIDComposerInfo(sidMetadata?.author, sidMetadata?.title);

  const sidEngine = useSettingsStore((s) => s.sidEngine);
  const setSidEngine = useSettingsStore((s) => s.setSidEngine);
  const sidHwMode = useSettingsStore((s) => s.sidHardwareMode);

  // ── Local state ────────────────────────────────────────────────────────────
  const [tunes, setTunes] = useState<ComposerTune[]>([]);
  const [tunesTotal, setTunesTotal] = useState(0);
  const [showAllTunes, setShowAllTunes] = useState(false);
  const [loadingTuneId, setLoadingTuneId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<SIDTabId>('profile');

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleLoadTune = useCallback(
    async (tune: ComposerTune) => {
      if (loadingTuneId !== null) return;
      setLoadingTuneId(tune.id);
      try {
        const buffer = await downloadHVSCFile(tune.path);
        const file = new File([buffer], tune.filename || tune.path.split('/').pop() || 'tune.sid');
        const result = await openSong({ kind: 'file', file }, { origin: 'dialog', sourceKey: `hvsc:${tune.path}` });
        if (result.ok) {
          if (!result.notified) notify.success(result.message);
          onClose();
        } else {
          notify.error(result.error);
        }
      } catch (err) {
        notify.error(err instanceof Error ? err.message : 'Failed to load tune');
      } finally {
        setLoadingTuneId(null);
      }
    },
    [loadingTuneId, onClose]
  );

  const handleSubsongChange = useCallback(
    async (newIdx: number) => {
      if (!sidMetadata || newIdx === sidMetadata.currentSubsong) return;
      try {
        const { getTrackerReplayer } = await import('@engine/TrackerReplayer');
        const engine = getTrackerReplayer().getC64SIDEngine();
        if (engine) {
          engine.setSubsong(newIdx);
          setSidMetadata({ ...sidMetadata, currentSubsong: newIdx });
          notify.success(`SID Subsong ${newIdx + 1}/${sidMetadata.subsongs}`);
        }
      } catch {
        notify.error('Failed to switch SID subsong');
      }
    },
    [sidMetadata, setSidMetadata]
  );

  /** The loaded SID traced into an editable GoatTracker song, opened through the normal .sng path. */
  const handleEditAsGoatTracker = useCallback(async () => {
    const sid = useFormatStore.getState().c64SidFileData;
    if (!sid || !sidMetadata) { notify.error('No SID loaded'); return; }
    const { sidToGoatTrackerSng } = await import('@/lib/import/formats/sidToSng');
    const conv = await sidToGoatTrackerSng(sid, sidMetadata.title);
    if (!conv) { notify.error('This SID could not be traced into notes'); return; }
    const name = `${sidMetadata.title || 'sid'}.sng`;
    const result = await openSong({ kind: 'bytes', name, bytes: conv.sng.slice().buffer }, { origin: 'dialog' });
    if (result.ok) { if (!result.notified) notify.success(result.message); onClose(); } else notify.error(result.error);
  }, [sidMetadata, onClose]);

  const handleEngineChange = useCallback(
    (value: string) => {
      const engine = value as SIDEngineType;
      setSidEngine(engine);
      notify.success(`SID engine changed to ${SID_ENGINES[engine].name}`);
    },
    [setSidEngine]
  );

  const handleSubsongPrev = useCallback(() => {
    if (!sidMetadata) return;
    const next = (sidMetadata.currentSubsong - 1 + sidMetadata.subsongs) % sidMetadata.subsongs;
    handleSubsongChange(next);
  }, [sidMetadata, handleSubsongChange]);

  const handleSubsongNext = useCallback(() => {
    if (!sidMetadata) return;
    const next = (sidMetadata.currentSubsong + 1) % sidMetadata.subsongs;
    handleSubsongChange(next);
  }, [sidMetadata, handleSubsongChange]);

  // ── Data fetching effects ──────────────────────────────────────────────────


  // Fetch discography
  useEffect(() => {
    if (!sidMetadata?.author) return;
    fetchComposerTunes({ author: sidMetadata.author, limit: 50 }).then((result) => {
      setTunes(result.tunes);
      setTunesTotal(result.total);
    });
  }, [sidMetadata?.author]);

  // ── Return ─────────────────────────────────────────────────────────────────

  return {
    // Store data
    sidMetadata,
    setSidMetadata,
    songDBInfo,
    sidEngine,
    setSidEngine,
    sidHwMode,
    // Local state
    composer,
    composerLoading,
    fileInfo,
    tunes,
    tunesTotal,
    showAllTunes,
    setShowAllTunes,
    loadingTuneId,
    activeTab,
    setActiveTab,
    // Handlers
    handleLoadTune,
    handleSubsongChange,
    handleEditAsGoatTracker,
    handleEngineChange,
    handleSubsongPrev,
    handleSubsongNext,
  };
}
