/**
 * FT2Toolbar - FastTracker II style toolbar with all controls
 *
 * Layout (based on original FT2):
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │ Pos:[00] [Ins][Del] │ BPM:[125] │ Ptn:[00] │ [Play sng.] [Play ptn.] │
 * │ Pat:[00]            │ Spd:[06]  │ Ln.:[64] │ [Stop]      [Rec.]      │
 * │ Len:[01]            │ Add:[01]  │ [Expd][Srnk]                        │
 * └─────────────────────────────────────────────────────────────────────────┘
 */

import { editorOfMode } from '@lib/formats/songCapabilities';
import React, { useRef, useState, useCallback, useEffect } from 'react';
import * as Tone from 'tone';
import { Button } from '@components/ui/Button';
import { FT2NumericInput } from './FT2NumericInput';
import { InstrumentSelector } from './InstrumentSelector';
import { FT2SubsongInput } from './FT2SubsongInput';
import { MIN_CHANNELS, MAX_CHANNELS } from '@/constants/trackerConstants';
import { useTrackerStore, useTransportStore, useProjectStore, useInstrumentStore, useUIStore, useEditorStore } from '@stores';
import { useShallow } from 'zustand/react/shallow';
import { notify } from '@stores/useNotificationStore';
import { shareCurrentSong, sendChangesBack, copyAuthorLink, canSendBack } from '@lib/share/shareService';
import { startReview, useShareInboxStore } from '@lib/share/shareInbox';
import { useSharePromptStore } from '@lib/share/sharePromptStore';
import { SONG_FILE_ACCEPT, SONG_FILE_EXTENSION } from '@lib/uprough/songFile';
import { renderSong } from '@lib/uprough/generateClient';
import { playAudition, stopAudition } from '@lib/uprough/auditionPlayer';
import { getToneEngine } from '@engine/ToneEngine';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { getTrackerScratchController } from '@engine/TrackerScratchController';
import { computePlayButtonAction } from '@/lib/tracker/playbackButtonAction';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore, gtDisplayRow } from '@stores/useGTUltraStore';
import { setFormatPlaybackPlaying, resetFormatPlaybackState } from '@engine/FormatPlaybackState';
import { gtUltraTogglePlay } from '@engine/gtultra/gtUltraTransport';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import { useCursorStore, songStartRow } from '@stores/useCursorStore';
import { Menu, FileUp, FileDown, FilePlus, Trash2 as ClearIcon, Wand2, HelpCircle, Info as InfoIcon, History as HistoryIcon, Gamepad2, Headphones, Tags, ChevronDown } from 'lucide-react';
import { UpRoughGenerateDialog } from '@components/dialogs/UpRoughGenerateDialog';
import { Fm1DubGenerateDialog } from '@components/dialogs/Fm1DubGenerateDialog';
import { LogoAnimation } from '@components/visualization/LogoAnimation';
import { SineScroller } from '@components/visualization/SineScroller';
import { NibblesGame } from '@components/visualization/NibblesGame';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import { usePanelsMenuItems } from '@components/layout/dock/usePanelsMenuItems';
import { useSongCapabilities } from '@hooks/useSongCapabilities';


import { FileBrowser } from '@components/dialogs/FileBrowser';
import { exportSong } from '@lib/export/exporters';
import { hasAnyConfirmedFormatViolation, channelCountIsFixed } from '@/lib/formatCompatibility';
import { openUserSong } from '@/lib/song/openUserSong';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { clearSavedProject, saveProjectToStorage } from '@hooks/useProjectPersistence';
import { useHistoryStore } from '@stores/useHistoryStore';
import { exportCurrentPatternToDb303 } from '@lib/import/Db303PatternConverter';
import { useAIStore } from '@stores/useAIStore';

import { CURRENT_VERSION } from '@generated/changelog';
import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { useDubStore } from '@stores/useDubStore';
import { TapTempoButton } from '@components/ui/TapTempoButton';
import { openUpRoughSong } from '@/lib/uprough/openUpRoughSong';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { setFormatOrderCursor, useFormatOrderCursor } from '@/lib/tracker/formatOrderPosition';


interface FT2ToolbarProps {
  onShowPatterns?: () => void;
  onShowExport?: () => void;
  onShowHelp?: (tab?: string) => void;
  onShowInstrumentFX?: () => void;
  showPatterns?: boolean;
  showInstrumentFX?: boolean;
  compact?: boolean;
}

export const FT2Toolbar: React.FC<FT2ToolbarProps> = React.memo(({
  onShowExport,
  onShowHelp,
}) => {
  const {
    patterns,
    currentPatternIndex,
    setCurrentPattern,
    resizePattern,
    setPatternOrder,
    patternOrder,
    currentPositionIndex,
    setCurrentPosition,
    reset: resetTracker,
  } = useTrackerStore(useShallow((s) => ({
    patterns: s.patterns,
    currentPatternIndex: s.currentPatternIndex,
    setCurrentPattern: s.setCurrentPattern,
    resizePattern: s.resizePattern,
    setPatternOrder: s.setPatternOrder,
    patternOrder: s.patternOrder,
    currentPositionIndex: s.currentPositionIndex,
    setCurrentPosition: s.setCurrentPosition,
    reset: s.reset,
  })));

  const { canUndo, canRedo } = useHistoryStore(useShallow((s) => ({
    canUndo: s.canUndo, canRedo: s.canRedo,
  })));

  const editorFullscreen = useUIStore((s) => s.editorFullscreen);

  /**
   * Undo and redo go through the tracker store's undoEdit/redoEdit, which
   * restore the patterns the history step itself recorded.
   *
   * These are registered with `useFT2ToolbarActions` so the NavBar can drive
   * them while this toolbar is hidden by dub-deck fullscreen, and the
   * registration deliberately outlives the unmount. Nothing here may capture
   * render state (a frozen pattern index would overwrite the wrong pattern);
   * the step carries its own indices.
   */
  const handleUndo = useCallback(() => {
    if (canUndo()) useTrackerStore.getState().undoEdit();
  }, [canUndo]);

  const handleRedo = useCallback(() => {
    if (canRedo()) useTrackerStore.getState().redoEdit();
  }, [canRedo]);

  const {
    editStep,
    setEditStep,
  } = useEditorStore(useShallow((s) => ({
    editStep: s.editStep,
    setEditStep: s.setEditStep,
  })));

  const {
    isPlaying,
    isLooping,
    bpm,
    setBPM,
    speed,
    setSpeed,
    setIsLooping,
    play,
    stop,
    setCurrentRow,
    reset: resetTransport,
  } = useTransportStore(useShallow((s) => ({
    isPlaying: s.isPlaying,
    isLooping: s.isLooping,
    bpm: s.bpm,
    setBPM: s.setBPM,
    speed: s.speed,
    setSpeed: s.setSpeed,
    setIsLooping: s.setIsLooping,
    play: s.play,
    stop: s.stop,
    setCurrentRow: s.setCurrentRow,
    reset: s.reset,
  })));

  const { resetProject } = useProjectStore(useShallow((s) => ({
    resetProject: s.resetProject,
  })));
  const { reset: resetInstruments } = useInstrumentStore(useShallow((s) => ({
    reset: s.reset,
  })));



  const editorMode = useFormatStore((s) => s.editorMode);
  const gtPlaying = useGTUltraStore((s) => s.playing);
  const gtOrderData = useGTUltraStore((s) => s.orderData);
  const gtRow = useGTUltraStore(gtDisplayRow);
  const gtLastRowIndex = useGTUltraStore((s) => s.patternLength);
  // An editor with its own transport (GoatTracker Ultra) plays from its own store.
  const ownTransport = editorOfMode(editorMode)?.transport === 'own';

  const engine = getToneEngine();
  // A song is opening (openSong publishes it): the Load button waits.
  const isLoading = useSongLoadStore((state) => state.depth > 0);
  // Re-render triggers for canSendBack(): a song load, and the Play prompt shown right after a share opens.
  useSharePromptStore((s) => s.name);
  const waitingReplies = useShareInboxStore((s) => s.waiting);
  const inboxBusy = useShareInboxStore((s) => s.busy);
  const [showNibbles, setShowNibbles] = useState(false);
  const [showAbout, setShowAbout] = useState(false);

  const [showFxPresetsMenu, setShowFxPresetsMenu] = useState(false);


  const [showFileBrowser, setShowFileBrowser] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [showUpRoughGenerate, setShowUpRoughGenerate] = useState(false);
  const [showFm1DubGenerate, setShowFm1DubGenerate] = useState(false);
  const aiOpen = useAIStore((s) => s.isOpen);
  const toggleAI = useAIStore((s) => s.toggle);

  // PERF: Memoize logo animation complete callback to prevent re-renders

  // Register db303 export function for console access
  React.useEffect(() => {
    // Reference the function to prevent tree-shaking
    void exportCurrentPatternToDb303;
  }, []);
  
  const fxPresetsMenuRef = useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!showFxPresetsMenu) return;
    const handleClickOutside = (e: PointerEvent) => {
      if (showFxPresetsMenu && fxPresetsMenuRef.current && !fxPresetsMenuRef.current.contains(e.target as Node)) {
        setShowFxPresetsMenu(false);
      }
    };
    document.addEventListener('pointerdown', handleClickOutside);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
    };
  }, [showFxPresetsMenu]);

  const handleSave = async () => {
    try {
      // Save to browser storage
      const saved = await saveProjectToStorage({ explicit: true });

      // Format-aware download: if a ProTracker MOD is loaded and the user hasn't
      // broken MOD compatibility, write the native .mod (Cinter or plain) instead
      // of a .dbx. Other formats / broken compat fall through to the .dbx export.
      // EVERY piece of song state this handler writes out is read live, for the
      // same reason the transport and undo handlers are: Save runs from the
      // NavBar while this toolbar is unmounted, and anything captured from its
      // last render would write the song as it was when the toolbar went away.
      // Partial liveness is the worst outcome — it saves a mix of current and
      // stale, which no reload can detect.
      const { patterns } = useTrackerStore.getState();
      const { instruments } = useInstrumentStore.getState();
      const { metadata } = useProjectStore.getState();
      const srcFmt = patterns[0]?.importMetadata?.sourceFormat as string | undefined;
      const isCinterSong = instruments.some(
        (i) => (i.parameters as Record<string, unknown> | undefined)?.cinter === 1,
      );
      const maxCh = Math.max(...patterns.map(p => p.channels.length));
      // .mod stores 8-bit PCM, so enhanced (16-bit) samples would be cut back; those songs save as .dbx.
      const { holdsEnhancedSample } = await import('@lib/audio/enhanceAllSamples');
      const enhancedCount = instruments.filter(holdsEnhancedSample).length;
      if (srcFmt === 'MOD' && !isCinterSong && enhancedCount > 0) {
        notify.info(`Saved as .dbx: ${enhancedCount} enhanced sample${enhancedCount === 1 ? '' : 's'} hold 16-bit audio that .mod would cut to 8-bit`, 6000);
      } else if ((srcFmt === 'MOD' || isCinterSong) && !hasAnyConfirmedFormatViolation() && maxCh <= 4 && instruments.length <= 31) {
        try {
          const { downloadBytes } = await import('@lib/export/Cinter4ModSave');
          if (isCinterSong) {
            // Save = a re-loadable working file: full MOD with the Cinter voices
            // RENDERED (not stripped), so it re-imports as audible, editable
            // instruments. The tiny crunched .cinter4 is an Export, not a Save.
            // Routed through the shared native-export router (cinterMode:'save').
            const { exportNativeFile } = await import('@lib/export/moduleExportService');
            const res = await exportNativeFile({ cinterMode: 'save' });
            if (res) downloadBytes(res.data, res.filename);
          } else {
            const { exportModuleFile } = await import('@lib/export/moduleExportService');
            const res = await exportModuleFile({
              format: 'mod', moduleName: metadata.name || 'song', channelLimit: 4,
            });
            downloadBytes(new Uint8Array(await res.data.arrayBuffer()),
              `${(metadata.name || 'song').replace(/[^a-zA-Z0-9._-]/g, '_')}.mod`);
            res.warnings.forEach((w) => notify.warning(w));
          }
          notify.success(saved ? `Saved & exported ${isCinterSong ? 'Cinter ' : ''}.mod!` : `Exported .mod!`, 2000);
          return;
        } catch (e) {
          console.warn('[Save] native .mod export failed, falling back to .dbx:', e);
          notify.warning(`.mod not written (${e instanceof Error ? e.message : String(e)}); saving as .dbx`);
        }
      }

      // Also download as .dbx file
      exportSong({ prettify: true });

      notify.success(saved ? 'Saved & downloaded!' : 'Downloaded!', 2000);
    } catch (error) {
      console.error('Failed to save:', error);
      notify.error('Failed to save');
    }
  };

  const pattern = patterns[currentPatternIndex];
  const patternLength = pattern?.length || 64;
  // GT Ultra: compute song length from order data (entries until 0xFF terminator)
  let songLength = patternOrder.length;
  if (ownTransport && gtOrderData[0]) {
    const od = gtOrderData[0];
    let len = 0;
    for (let i = 0; i < od.length; i++) {
      if (od[i] === 0xFF) break;
      len++;
    }
    songLength = len || 1;
  }

  const handlePositionChange = (newPos: number) => {
    setFormatOrderCursor(editorMode, newPos);
    setCurrentPosition(newPos);
  };

  const handlePatternChange = (newPat: number) => {
    // Update the pattern index at the current order position
    const newOrder = [...patternOrder];
    newOrder[currentPositionIndex] = newPat;
    setPatternOrder(newOrder);
    setCurrentPattern(newPat);
  };

  // Handle song length changes (add/remove from pattern order)
  const handleSongLengthChange = (newLength: number) => {
    const currentLength = patternOrder.length;
    if (newLength > currentLength) {
      // Add more pattern slots to the order
      const newOrder = [...patternOrder];
      for (let i = currentLength; i < newLength; i++) {
        // Add the last pattern in the order, or pattern 0 if order is empty
        newOrder.push(patternOrder[patternOrder.length - 1] ?? 0);
      }
      setPatternOrder(newOrder);
    } else if (newLength < currentLength && newLength >= 1) {
      // Remove positions from the end of the order
      const newOrder = patternOrder.slice(0, newLength);
      setPatternOrder(newOrder);
      // Ensure current position is valid
      if (currentPositionIndex >= newLength) {
        setCurrentPosition(newLength - 1);
      }
    }
  };

  const handlePlaySong = async () => {
    // CRITICAL for iOS: Tone.start() MUST be called synchronously within user gesture
    // before any async work (engine.init fetches WASM). Fire-and-forget is fine.
    Tone.start();

    // Read the transport LIVE rather than from the render that defined this
    // handler.
    //
    // These handlers are registered with `useFT2ToolbarActions` so the NavBar
    // can drive the transport while this toolbar is hidden by dub-deck
    // fullscreen — and the registration deliberately outlives the unmount. But
    // an unmounted component stops rendering, so a value captured from its last
    // render freezes there. The NavBar computes its LABEL from the live store
    // while calling a handler frozen at `isPlaying === false`: the button reads
    // "Stop Song" and tries to start playback again. Reported repeatedly as the
    // dub-deck transport "not working".
    const isPlaying = useTransportStore.getState().isPlaying;

    // GT Ultra: delegate to its own engine
    const editorMode = useFormatStore.getState().editorMode;
    const editor = editorOfMode(editorMode);
    if (editor?.transport === 'own') {
      await gtUltraTogglePlay();
      return;
    }

    // If already playing (song OR pattern loop), Play Song acts as Stop.
    if (isPlaying) {
      // WASM singleton engines: stop directly (no live mode switch / scratch support)
      if (editor?.transport === 'wasm') {
        const wasmPos = useWasmPositionStore.getState();
        if (wasmPos.active) {
          setCurrentRow(wasmPos.row);
          useCursorStore.getState().cursor.rowIndex !== wasmPos.row &&
            useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, rowIndex: wasmPos.row } });
          if (editor?.wasmSongPosition && wasmPos.songPos >= 0) {
            setCurrentPosition(wasmPos.songPos, true);
          }
        }
        getTrackerReplayer().stop();
        stop();
        engine.stop();
        return;
      }
      // Play Song is the master Stop while anything plays (song OR pattern loop).
      // computePlayButtonAction('song', playing, *) === 'stop' in both modes.
      getTrackerScratchController().triggerElectronicBrake();
      return;
    }

    setIsLooping(false);
    // Play Song starts at the cursor row of the current order position, not the song start.
    setCurrentRow(songStartRow());
    await engine.init();

    // WASM singleton engines (MusicLine, JamCracker): skip engine.stop()+delay.
    // The stop() mute/unmute cycle interferes with WASM audio output routing.
    // The WASM engine handles its own init/load via startNativeEngines.
    if (editor?.transport === 'wasm') {
      await play();
      return;
    }

    // Reset ToneEngine state before first play — matches what playStopToggle does.
    // Without this, native synth audio routing is broken on first play.
    engine.stop();
    await new Promise(r => setTimeout(r, 60)); // Wait for mute/unmute cycle (50ms)
    await play();
    // Position restore handled by usePatternPlayback (seekTo before replayer.play)
  };

  const handlePlayPattern = async () => {
    // CRITICAL for iOS: Tone.start() MUST be called synchronously within user gesture
    Tone.start();

    // Live transport state — see `handlePlaySong` for why a captured value goes
    // stale once this toolbar unmounts for dub-deck fullscreen.
    const { isPlaying, isLooping } = useTransportStore.getState();

    // GT Ultra: delegate to its own engine (pattern play = same as song play for GT)
    const editorMode2 = useFormatStore.getState().editorMode;
    if (editorOfMode(editorMode2)?.transport === 'own') {
      const gtStore = useGTUltraStore.getState();
      const gtEngine = gtStore.engine;
      if (!gtEngine) return;
      const ctx = Tone.getContext().rawContext as AudioContext;
      if (ctx.state !== 'running') await ctx.resume();
      if (gtStore.playing) {
        gtEngine.stop();
        gtStore.setPlaying(false);
        setFormatPlaybackPlaying(false);
      } else {
        resetFormatPlaybackState();
        gtEngine.play();
        gtStore.setPlaying(true);
        setFormatPlaybackPlaying(true);
      }
      return;
    }

    // If already playing, either Stop (same mode) or SWITCH to pattern-loop (from
    // song mode) without stopping. See computePlayButtonAction.
    if (isPlaying) {
      // JamCracker has no live song/pattern switch: stop directly. MusicLine switches to pattern loop.
      if (editorMode2 === 'jamcracker') {
        getTrackerReplayer().stop();
        stop();
        engine.stop();
        return;
      }
      const action = computePlayButtonAction('pattern', isPlaying, isLooping);
      if (action === 'switch') {
        // Was playing the full song → loop the current pattern without stopping.
        // Force a warm reload so the effect rebuilds the 1-entry loop list.
        getTrackerReplayer().forceReloadOnce = true;
        setIsLooping(true);
        return;
      }
      // Already looping — Play Pattern NEVER stops. Restart the current pattern
      // from the top. (Explicit stop is Shift+click / context menu / Stop Song.)
      const replayer = getTrackerReplayer();
      replayer.forcePosition(replayer.getSongPos(), 0);
      setCurrentRow(0);
      return;
    }
    setIsLooping(true);
    setCurrentRow(0);
    await engine.init();
    // Reset ToneEngine state before first play — matches what playStopToggle does.
    // Without this, native synth audio routing is broken on first play.
    engine.stop();
    await new Promise(r => setTimeout(r, 60));
    await play();
    // Position restore handled by usePatternPlayback (seekTo before replayer.play)
  };

  // Play Song doubles as the master Stop: it reads "Stop Song" and brakes
  // whenever anything is playing, including a pattern loop (Play Pattern never
  // stops, so the song button is the only stop control on the transport row).
  const isPlayingSong = ownTransport ? gtPlaying : isPlaying;
  const isPlayingPattern = ownTransport ? false : (isPlaying && isLooping);

  const stripCollapsed = useDubStore((s) => s.stripCollapsed);

  // Register stable handler wrappers in the actions store so NavBar can
  // invoke them when the dub deck expands and the toolbar row is hidden.
  const _playSongRef      = useRef(handlePlaySong);
  const _playPatternRef   = useRef(handlePlayPattern);
  const _saveRef          = useRef(handleSave);
  const _undoRef          = useRef(handleUndo);
  const _redoRef          = useRef(handleRedo);
  _playSongRef.current    = handlePlaySong;
  _playPatternRef.current = handlePlayPattern;
  _saveRef.current        = handleSave;
  _undoRef.current        = handleUndo;
  _redoRef.current        = handleRedo;

  useEffect(() => {
    useFT2ToolbarActions.getState().register({
      playSong:        () => _playSongRef.current(),
      playPattern:     () => _playPatternRef.current(),
      save:            () => _saveRef.current(),
      undo:            () => _undoRef.current(),
      redo:            () => _redoRef.current(),
    });
    // Keep the last registered handlers alive when the toolbar unmounts because
    // the Dub Deck expands by toggling editorFullscreen, which hides this
    // component while the NavBar transport row is still visible.
  }, []); // stable wrappers — refs always point to latest handlers

  // WASM engines (MusicLine etc.) report position to wasmPositionStore, not trackerStore
  const wasmSongPos = useWasmPositionStore(s => s.songPos);
  const wasmActive = useWasmPositionStore(s => s.active);
  const formatOrderCursor = useFormatOrderCursor(editorMode);
  const displayPositionIndex = (isPlaying && wasmActive) ? Math.min(wasmSongPos, patternOrder.length - 1)
    : (!isPlaying && formatOrderCursor !== null) ? formatOrderCursor : currentPositionIndex;

  // Channel count: the store's own add / remove actions, so format limits and the cursor clamp apply.
  const channelCount = pattern?.channels.length ?? 0;
  const handleChannelCountChange = (target: number) => {
    const store = useTrackerStore.getState();
    const count = () => useTrackerStore.getState().patterns[0]?.channels.length ?? 0;
    // Stop when a channel was not added: the format-limit dialog is open, or MAX_CHANNELS was hit.
    for (let n = channelCount; n < target; n++) { const before = count(); store.addChannel(); if (count() === before) break; }
    for (let n = channelCount; n > target; n--) store.removeChannel(n - 1);
  };

  const handleLengthChange = (newLength: number) => {
    if (newLength < 1 || newLength > 256) return;
    // GoatTracker: resize the GT patterns in WASM; the projection redraws the grid from them
    if (editorMode === 'goattracker') {
      void import('@/engine/gtultra/gtTrackerProjection').then((m) => m.setGTPositionLength(currentPatternIndex, newLength));
      return;
    }
    resizePattern(currentPatternIndex, newLength);
  };

  const handleImportUpRoughSong = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = SONG_FILE_ACCEPT;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        await openUpRoughSong(await file.text());
        notify.success('Up Rough song imported');
      } catch (e) {
        notify.error(e instanceof Error ? e.message : String(e));
      }
    };
    input.click();
  };

  const handleExportUpRoughSong = () => {
    try {
      const text = useTrackerStore.getState().exportUpRoughSong();
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `song${SONG_FILE_EXTENSION}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };

  // One audition at a time: a new click cancels the render still in flight.
  const previewAbortRef = useRef<AbortController | null>(null);
  const handlePreviewUpRoughSong = async () => {
    previewAbortRef.current?.abort();
    const ac = new AbortController();
    previewAbortRef.current = ac;
    stopAudition();
    try {
      const text = useTrackerStore.getState().exportUpRoughSong();
      notify.info('Rendering with the Up Rough synth, this can take up to a minute...');
      const wav = await renderSong(text, ac.signal);
      if (ac.signal.aborted) return;
      await playAudition(wav);
    } catch (e) {
      if (ac.signal.aborted) return;
      notify.error(e instanceof Error ? e.message : String(e));
    }
  };

  const caps = useSongCapabilities();
  const hasUpRoughSong = useTrackerStore((s) => s.upRoughMeta !== null);
  const upRoughReason = hasUpRoughSong ? undefined : 'No Up Rough song is loaded: import one first';
  const noGridReason = caps.reason('pattern-grid') ?? undefined;
  const panelsMenuItems = usePanelsMenuItems('tracker');
  const hamburgerMenuItems: MenuItemType[] = [
    { id: 'export', label: 'Export', icon: <FileUp size={14} />, shortcut: '⌘⇧E', onClick: () => onShowExport?.() },
    { id: 'generate-uprough-song', label: 'Generate Up Rough Song...', icon: <Wand2 size={14} />, onClick: () => setShowUpRoughGenerate(true) },
    { id: 'generate-dub-techno-song', label: 'Generate Dub Techno Song...', icon: <Wand2 size={14} />, onClick: () => setShowFm1DubGenerate(true) },
    { id: 'import-uprough-song', label: 'Import Up Rough Song...', icon: <FileDown size={14} />, onClick: handleImportUpRoughSong },
    { id: 'export-uprough-song', label: 'Export Up Rough Song...', icon: <FileUp size={14} />, disabled: !hasUpRoughSong, title: upRoughReason, onClick: handleExportUpRoughSong },
    { id: 'preview-uprough-song', label: 'Preview Up Rough Song', icon: <Headphones size={14} />, disabled: !hasUpRoughSong, title: upRoughReason, onClick: handlePreviewUpRoughSong },
    { id: 'new', label: 'New Song', icon: <FilePlus size={14} />, onClick: () => useUIStore.getState().openNewSongWizard() },
    { id: 'revisions', label: 'Revisions', icon: <HistoryIcon size={14} />, onClick: () => useUIStore.getState().openModal('revisions') },
    // Hidden, not disabled: a song format without dispatch chips never has registers to show.
    ...(caps.has('chip-registers') ? [{ id: 'register-view', label: 'Register View', onClick: () => useUIStore.getState().openModal('register-view') }] : []),
    { id: 'log-viewer', label: 'Log Viewer', onClick: () => useUIStore.getState().openModal('log-viewer') },
    { id: 'panels', label: 'Panels', submenu: panelsMenuItems },
    { id: 'song-cleanup', label: 'Song Cleanup...', disabled: noGridReason !== undefined, title: noGridReason, onClick: () => useUIStore.getState().openDialogCommand('song-cleanup') },
    { id: 'clear', label: 'Clear All Patterns', icon: <ClearIcon size={14} />, danger: true, disabled: noGridReason !== undefined, title: noGridReason, onClick: () => setShowClearModal(true) },
    { type: 'divider' as const },
    { id: 'ai', label: 'AI Composition', icon: <Wand2 size={14} />, checked: aiOpen, onClick: toggleAI },
    { type: 'divider' as const },
    { id: 'info', label: 'Song Info', icon: <InfoIcon size={14} />, onClick: () => { const s = useUIStore.getState(); if (s.modalOpen === 'moduleInfo') { s.closeModal(); } else { s.openModal('moduleInfo'); } } },
    { id: 'song-metadata', label: 'Song Metadata...', icon: <Tags size={14} />, onClick: () => useUIStore.getState().openModal('songMetadata') },
    { type: 'divider' as const },
    { id: 'help', label: 'Help & Shortcuts', icon: <HelpCircle size={14} />, shortcut: '?', onClick: () => onShowHelp?.() },
    { id: 'about', label: 'About DEViLBOX', onClick: () => setShowAbout(true) },
    { id: 'nibbles', label: 'Nibbles', icon: <Gamepad2 size={14} />, onClick: () => setShowNibbles(true) },
  ];

  // Action buttons — rendered in row 2 normally, or inline in row 1 when fullscreened.
  const actionButtons = (
    <>
      <DropdownButton
        items={hamburgerMenuItems}
        zIndex={200}
        className="inline-flex items-center justify-center gap-2 font-medium transition-colors focus:outline-none btn-ghost btn-sm px-1.5"
      >
        <Menu size={16} />
      </DropdownButton>
      {/* Transport buttons never take focus: keys belong to the pattern editor, and a focused button shows the focus ring on the next key press. */}
      <Button variant={isPlayingSong ? 'danger' : 'primary'} size="sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (isPlayingSong && e.shiftKey) { e.preventDefault(); getTrackerScratchController().triggerPowerCut(); }
          else if (isPlaying && (e.altKey || e.metaKey)) {
            e.preventDefault();
            const replayer = getTrackerReplayer();
            replayer.forcePosition(0, 0);
            setIsLooping(false);
          }
          else { handlePlaySong(); }
        }}
        onContextMenu={(e) => {
          if (isPlayingSong) { e.preventDefault(); getTrackerScratchController().triggerPowerCut(); }
        }}
        title={isPlayingSong ? 'Click: Stop (spindown) · Alt+click: Restart · Shift+click: Power off' : 'Play Song'}
        className="min-w-[72px]">{isPlayingSong ? 'Stop Song' : 'Play Song'}</Button>
      <Button variant="primary" size="sm"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (isPlayingPattern && e.shiftKey) { e.preventDefault(); getTrackerScratchController().triggerPowerCut(); }
          else if (isPlaying && (e.altKey || e.metaKey)) {
            e.preventDefault();
            const replayer = getTrackerReplayer();
            replayer.forcePosition(replayer.getSongPos(), 0);
            setIsLooping(true);
          }
          else { handlePlayPattern(); }
        }}
        onContextMenu={(e) => {
          if (isPlayingPattern) { e.preventDefault(); getTrackerScratchController().triggerPowerCut(); }
        }}
        title={isPlayingPattern ? 'Click: Restart pattern · Shift+click: Power off' : 'Play Pattern'}
        className="min-w-[88px]">Play Pattern</Button>
      <Button variant="ghost" size="sm" onClick={() => setShowFileBrowser(true)} disabled={isLoading} loading={isLoading}>Load</Button>
      <Button variant="ghost" size="sm" onClick={handleSave} title="Save to browser & download .dbx (Ctrl+S)">Save</Button>
      <DropdownButton
        items={() => [
          { id: 'share', label: 'Share', title: 'Copy a link that opens this song', onClick: () => void shareCurrentSong() },
          { id: 'send-back', label: 'Send Changes Back', title: "Send this song's edits to the author of the share link it came from", disabled: !canSendBack(), onClick: () => void sendChangesBack() },
          { id: 'author-link', label: 'Copy Author Link', title: 'Copy a private link that opens your inbox of changes sent back on another device', onClick: () => void copyAuthorLink() },
        ]}
        zIndex={200}
        dataUi="button"
        className="inline-flex items-center justify-center gap-1 font-medium transition-colors focus:outline-none btn-ghost btn-sm px-1.5"
      >
        Share <ChevronDown size={12} />
      </DropdownButton>
      {waitingReplies.length > 0 && (
        <Button variant="primary" size="sm" disabled={inboxBusy} onClick={() => void startReview(waitingReplies[0])}>
          {waitingReplies.length} {waitingReplies.length === 1 ? 'change' : 'changes'} waiting
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={handleUndo} disabled={!canUndo()} title="Undo (Ctrl+Z)">Undo</Button>
      <Button variant="ghost" size="sm" onClick={handleRedo} disabled={!canRedo()} title="Redo (Ctrl+Shift+Z)">Redo</Button>
    </>
  );

  return (
    <div className="ft2-toolbar">
      {editorFullscreen ? (
        /* Fullscreen compact mode: single row with numerics + action buttons side by side */
        <div className="flex items-center gap-1.5 w-full overflow-x-auto no-scrollbar py-[3px] px-[3px]">
          <div className="ft2-toolbar-row shrink-0">
            <div className="ft2-section ft2-col-1">
              <FT2NumericInput label="Pos" value={displayPositionIndex} onChange={handlePositionChange} min={0} max={patternOrder.length - 1} />
            </div>
            <div className="ft2-section ft2-col-3">
              <FT2NumericInput label="Pat" value={patternOrder[displayPositionIndex] ?? currentPatternIndex} onChange={handlePatternChange} min={0} max={patterns.length - 1} />
            </div>
            <div className="ft2-section ft2-col-4">
              <FT2NumericInput label="Step" value={editStep} onChange={setEditStep} min={0} max={16} />
            </div>
            <div className="ft2-section ft2-col-3">
              <FT2NumericInput label="Spd" value={speed} onChange={setSpeed} min={1} max={31} />
            </div>
            <div className="ft2-section ft2-col-2">
              <FT2NumericInput label="BPM" value={bpm} onChange={setBPM} min={32} max={255} throttleMs={50} />
            </div>
            <div className="ft2-section shrink-0"><TapTempoButton /></div>
          </div>
          <div className="ft2-section shrink-0">
            <FT2NumericInput label="Channels" value={channelCount} onChange={handleChannelCountChange} min={channelCountIsFixed() ? channelCount : MIN_CHANNELS} max={channelCountIsFixed() ? channelCount : MAX_CHANNELS} />
          </div>
          <FT2SubsongInput className="ft2-section shrink-0" />
          <div className="w-px h-5 bg-dark-border shrink-0" />
          <InstrumentSelector />
          {/* In dub-deck-expanded state the strip sets editorFullscreen=true and
              NavBar shows the transport — hide here to avoid duplication */}
          {stripCollapsed && (
            <>
              <div className="w-px h-5 bg-dark-border shrink-0" />
              {actionButtons}
            </>
          )}
        </div>
      ) : (
        /* Normal two-row layout */
        <>
          <div className="flex flex-1 min-w-0 flex-wrap gap-y-1 items-start overflow-hidden">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="ft2-toolbar-row">
                <div className="ft2-section ft2-col-1">
                  <FT2NumericInput label="Position" value={displayPositionIndex} onChange={handlePositionChange} min={0} max={patternOrder.length - 1} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Pattern" value={patternOrder[displayPositionIndex] ?? currentPatternIndex} onChange={handlePatternChange} min={0} max={patterns.length - 1} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput
                    label="Length"
                    value={patternLength}
                    onChange={handleLengthChange}
                    min={1}
                    max={256}
                    presets={[
                      { label: '16 rows', value: 16 },
                      { label: '32 rows', value: 32 },
                      { label: '48 rows', value: 48 },
                      { label: '64 rows (default)', value: 64 },
                      { label: '96 rows', value: 96 },
                      { label: '128 rows', value: 128 },
                      { label: '192 rows', value: 192 },
                      { label: '256 rows (max)', value: 256 },
                    ]}
                  />
                </div>
                {ownTransport && (
                  <div className="ft2-section ft2-col-3">
                    <FT2NumericInput label="Row" value={gtRow} onChange={(row) => useGTUltraStore.getState().setCursor({ row })} min={0} max={gtLastRowIndex} />
                  </div>
                )}
                <div className="ft2-section ft2-col-4">
                  <FT2NumericInput label="Edit Step" value={editStep} onChange={setEditStep} min={0} max={16} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Speed" value={speed} onChange={setSpeed} min={1} max={31} />
                </div>
                <div className="ft2-section ft2-col-2">
                  <FT2NumericInput label="BPM" value={bpm} onChange={setBPM} min={32} max={255} throttleMs={50} />
                </div>
                <div className="ft2-section shrink-0"><TapTempoButton /></div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Song Len" value={songLength} onChange={handleSongLengthChange} min={1} max={256} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Channels" value={channelCount} onChange={handleChannelCountChange} min={channelCountIsFixed() ? channelCount : MIN_CHANNELS} max={channelCountIsFixed() ? channelCount : MAX_CHANNELS} />
                </div>
                <FT2SubsongInput className="ft2-section ft2-col-3" />
                    <div className="ft2-section">
                  <InstrumentSelector />
                </div>
              </div>
            </div>
          </div>
          {/* Hide action row when dub deck is expanded — NavBar shows them there */}
          {stripCollapsed && (
            <div className="flex items-center gap-1.5 w-full overflow-x-auto no-scrollbar py-[3px] px-[3px]">
              {actionButtons}
            </div>
          )}
        </>
      )}

      <FileBrowser isOpen={showFileBrowser} onClose={() => setShowFileBrowser(false)} mode="load" onLoad={async (data, filename) => {
        // The file loader handles every one of these (DB303 XML preset or
        // pattern, MIDI, JSON / .dbx project). This handler parsed and applied
        // each itself, differently from a drop (2026-09-29 audit).
        try {
          const body = typeof (data as unknown) === 'string' || data instanceof ArrayBuffer || data instanceof Blob
            ? (data as unknown as BlobPart)
            : JSON.stringify(data);
          const { loadFile } = await import('@lib/file/UnifiedFileLoader');
          const result = await loadFile(new File([body], filename));
          if (result.success === true) notify.success(result.message);
          else if (result.success === false) notify.error(result.error);
        } catch { notify.error('Failed to load file'); }
      }} onLoadTrackerModule={async (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => {
        // openSong shows the import dialog (the one in the tracker view) only when
        // the file has a real choice, and opens it directly otherwise.
        await openUserSong(new File([buffer], filename), 'filebrowser', companionFiles, (message) => notify.error(message), sourceKey);
      }} />

      <UpRoughGenerateDialog isOpen={showUpRoughGenerate} onClose={() => setShowUpRoughGenerate(false)} />
      <Fm1DubGenerateDialog isOpen={showFm1DubGenerate} onClose={() => setShowFm1DubGenerate(false)} />

      {/* Clear Modal */}
      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        closeOnEnter={false}
        closeOnBackdropClick={false}
        size="sm"
        className="!bg-dark-bgSecondary"
      >
          <div className="p-6">
            <h2 className="text-lg font-bold text-text-primary mb-4">Clear Project</h2>
            <p className="text-sm text-text-secondary mb-6">What would you like to clear?</p>
            <div className="flex flex-col gap-2">
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  if (isPlaying) { stop(); engine.releaseAll(); }
                  resetInstruments();
                  resetProject();
                  setShowClearModal(false);
                  notify.success('Instruments cleared');
                }}
              >
                Clear Instruments
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  if (isPlaying) { stop(); engine.releaseAll(); }
                  resetTracker();
                  resetProject();
                  setShowClearModal(false);
                  notify.success('Song data cleared');
                }}
              >
                Clear Song Data
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  if (isPlaying) { stop(); engine.releaseAll(); }
                  resetInstruments();
                  resetTracker();
                  resetProject();
                  setShowClearModal(false);
                  notify.success('Project cleared');
                }}
              >
                Clear Both
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  if (isPlaying) { stop(); engine.releaseAll(); }
                  resetInstruments();
                  resetTracker();
                  resetTransport();
                  resetProject();
                  void clearSavedProject();
                  setShowClearModal(false);
                  notify.success('Reset to defaults');
                }}
              >
                Reset to Defaults
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowClearModal(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
      </Modal>

      {/* Nibbles Game Dialog */}
      <Modal
        isOpen={showNibbles}
        onClose={() => setShowNibbles(false)}
        closeOnEnter={false}
        size="xl"
        backdropOpacity="dark"
        className="flex flex-col"
      >
            <ModalHeader title="Nibbles" onClose={() => setShowNibbles(false)} />
            <div style={{ aspectRatio: '51 / 23' }}>
              <NibblesGame onExit={() => setShowNibbles(false)} />
            </div>
      </Modal>

      {/* About Dialog */}
      <Modal
        isOpen={showAbout}
        onClose={() => setShowAbout(false)}
        closeOnEnter={false}
        size="lg"
        backdropOpacity="dark"
      >
            <ModalHeader title="About DEViLBOX" onClose={() => setShowAbout(false)} />
            <div className="flex flex-col items-center">
              <div className="w-full h-[200px] flex items-center justify-center">
                <LogoAnimation height={200} onComplete={() => {}} />
              </div>
              <div className="text-center py-3 px-4">
                <div className="text-lg font-bold text-text-primary">DEViLBOX</div>
                <div className="text-xs text-text-muted">v{CURRENT_VERSION}</div>
                <div className="text-xs text-text-muted mt-2">Music tracker &amp; chiptune workstation</div>
              </div>
              <div className="w-full border-t border-dark-border">
                <SineScroller height={50} />
              </div>
            </div>
      </Modal>
    </div>
  );
});
