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
import { holdPlay } from '@/lib/startup/bootRestore';
import { Button } from '@components/ui/Button';
import { FT2NumericInput } from './FT2NumericInput';
import { InstrumentSelector } from './InstrumentSelector';
import { FT2SubsongInput } from './FT2SubsongInput';
import { MIN_CHANNELS, MAX_CHANNELS } from '@/constants/trackerConstants';
import { useTrackerStore, useTransportStore, useUIStore, useEditorStore } from '@stores';
import { useShallow } from 'zustand/react/shallow';
import { notify } from '@stores/useNotificationStore';
import { reviewNextReply, useShareInboxStore } from '@lib/share/shareInbox';
import { useOpenedShareStore } from '@lib/share/openedShare';
import { getToneEngine } from '@engine/ToneEngine';
import { startMainOutput } from '@engine/audio/mainOutputDevice';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { getTrackerScratchController } from '@engine/TrackerScratchController';
import { computePlayButtonAction } from '@/lib/tracker/playbackButtonAction';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore, gtDisplayRow } from '@stores/useGTUltraStore';
import { setFormatPlaybackPlaying, resetFormatPlaybackState } from '@engine/FormatPlaybackState';
import { gtUltraTogglePlay } from '@engine/gtultra/gtUltraTransport';
import { useWasmPositionStore } from '@stores/useWasmPositionStore';
import { useCursorStore, songStartRow } from '@stores/useCursorStore';
import { panesHoldTheirPatterns, playheadOwnsCursor } from '@stores/useSplitPatternStore';
import { PlatformLogos } from './PlatformLogos';
import { ChevronDown } from 'lucide-react';
import { DropdownButton } from '@components/common/ContextMenu';
import { MainMenu, fileMenuItems, shareMenuItems, waitingRepliesLabel } from '@components/layout/MainMenu';
import { useSideRailShown, useTopBarHidden } from '@components/layout/useTopBarHidden';
import { CalmGroup, useCalmLayout, useMoreControls } from '@components/ui/CalmLayout';


import { FileBrowser } from '@components/dialogs/FileBrowser';
import { channelCountIsFixed } from '@/lib/formatCompatibility';
import { openUserSong } from '@/lib/song/openUserSong';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { saveSong } from '@lib/export/songSave';
import { useHistoryStore } from '@stores/useHistoryStore';
import { exportCurrentPatternToDb303 } from '@lib/import/Db303PatternConverter';

import { useFT2ToolbarActions } from '@stores/useFT2ToolbarActions';
import { TapTempoButton } from '@components/ui/TapTempoButton';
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

export const FT2Toolbar: React.FC<FT2ToolbarProps> = React.memo(() => {
  const {
    patterns,
    currentPatternIndex,
    setCurrentPattern,
    resizePattern,
    setPatternOrder,
    patternOrder,
    currentPositionIndex,
    setCurrentPosition,
  } = useTrackerStore(useShallow((s) => ({
    patterns: s.patterns,
    currentPatternIndex: s.currentPatternIndex,
    setCurrentPattern: s.setCurrentPattern,
    resizePattern: s.resizePattern,
    setPatternOrder: s.setPatternOrder,
    patternOrder: s.patternOrder,
    currentPositionIndex: s.currentPositionIndex,
    setCurrentPosition: s.setCurrentPosition,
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
  // Re-render triggers for canSendBack(): a song load, and the share id set after the song opened or was restored.
  useOpenedShareStore((s) => s.opened);
  const waitingReplies = useShareInboxStore((s) => s.waiting);
  const newReplies = waitingReplies.filter((r) => !r.handled).length;
  const inboxBusy = useShareInboxStore((s) => s.busy);

  const [showFxPresetsMenu, setShowFxPresetsMenu] = useState(false);


  const [showFileBrowser, setShowFileBrowser] = useState(false);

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

  // Save reads the live stores itself (it also runs from the NavBar while this toolbar is unmounted).
  const handleSave = () => saveSong();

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
    if (holdPlay(() => void handlePlaySong(), true)) return;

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
          playheadOwnsCursor() && useCursorStore.getState().cursor.rowIndex !== wasmPos.row &&
            useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, rowIndex: wasmPos.row } });
          if (editor?.wasmSongPosition && wasmPos.songPos >= 0 && !panesHoldTheirPatterns(wasmPos.songPos)) {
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
    if (!await startMainOutput()) return;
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
    if (holdPlay(() => void handlePlayPattern(), false)) return;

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
      if (ctx.state !== 'running' && !await startMainOutput()) return;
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
    if (!await startMainOutput()) return;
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

  const stripCollapsed = useUIStore((s) => s.bottomPanel !== 'dub');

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

  const handleLoad = () => setShowFileBrowser(true);
  const handleReviewReply = () => void reviewNextReply();
  const waitingLabel = waitingRepliesLabel(newReplies);
  // Phone and narrow window: the fixed top bar is hidden, so its Menu is shown here instead. Not beside the
  // side rail: the rail's Menu has every entry of this one (owner 2026-12-24).
  const topBarHidden = useTopBarHidden();
  const railShown = useSideRailShown();
  // Modern Dark only: rarely used fields go behind More when the row is too narrow for all of them.
  const [toolbarRow, setToolbarRow] = useState<HTMLDivElement | null>(null);
  const more = useMoreControls('sm', 'default', toolbarRow);
  const calm = useCalmLayout();

  // Owner 2026-12-22: Play Song, Play Pattern, then one File button (Load, Save, Save As, Export, Share), all left of
  // Position in the one row. Undo and Redo are in the Menu only. No second button row.
  const actionButtons = (
    <>
      {topBarHidden && !railShown && <MainMenu size="sm" />}
      <CalmGroup label="Transport" flat hideLabel>
      <div className="ft2-section shrink-0">
      {/* Transport buttons never take focus: keys belong to the pattern editor, and a focused button shows the focus ring on the next key press. */}
      <Button variant={isPlayingSong ? 'danger' : 'primary'} size="sm" aria-pressed={isPlayingSong}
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
        data-transport="play-song"
        className="min-w-[72px]">{isPlayingSong ? 'Stop Song' : 'Play Song'}</Button>
      <Button variant="primary" size="sm" aria-pressed={isPlayingPattern}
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
        data-transport="play-pattern"
        title={isPlayingPattern ? 'Click: Restart pattern · Shift+click: Power off' : 'Play Pattern'}
        className="min-w-[88px]">Play Pattern</Button>
      </div>
      </CalmGroup>
      <CalmGroup label="File" flat hideLabel>
      <div className="ft2-section ft2-file-section shrink-0">
      <DropdownButton
        items={() => fileMenuItems(isLoading, handleLoad)}
        zIndex={200}
        dataUi="file-menu"
        title="File: Load, Save, Save As and Export"
        className="inline-flex items-center justify-center gap-1 font-normal transition-colors focus:outline-none btn btn-sm"
      >
        File <ChevronDown size={12} />
      </DropdownButton>
      <DropdownButton
        items={() => shareMenuItems()}
        zIndex={200}
        dataUi="share-menu"
        title="Share: Share, Send Changes Back, Copy Author Link and Collab"
        className="inline-flex items-center justify-center gap-1 font-normal transition-colors focus:outline-none btn btn-sm"
      >
        Share <ChevronDown size={12} />
      </DropdownButton>
      {waitingReplies.length > 0 && (
        <Button variant="primary" size="sm" disabled={inboxBusy} onClick={handleReviewReply}>
          {waitingLabel}
        </Button>
      )}
      </div>
      </CalmGroup>
    </>
  );

  return (
    <div className={calm ? 'ft2-toolbar ft2-toolbar-calm' : 'ft2-toolbar'}>
      <PlatformLogos rows={1} />
      {editorFullscreen ? (
        /* Fullscreen compact mode: single row with numerics + action buttons side by side */
        <div className="flex items-center gap-1.5 w-full overflow-x-auto no-scrollbar py-[3px] px-[3px]">
          {/* In dub-deck-expanded state the strip sets editorFullscreen=true and
              NavBar shows the transport — hide here to avoid duplication */}
          {stripCollapsed && actionButtons}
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
        </div>
      ) : (
        /* Normal layout: one wrapping row */
        <>
          <div className="flex flex-1 min-w-0 flex-wrap gap-y-1 items-start overflow-hidden">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="ft2-toolbar-row" ref={setToolbarRow}>
                {/* Hidden while the dub deck is expanded: the NavBar shows the transport there */}
                {stripCollapsed && actionButtons}
                <CalmGroup label="Song position" flat hideLabel>
                <div className="ft2-section ft2-col-1">
                  <FT2NumericInput label="Position" value={displayPositionIndex} onChange={handlePositionChange} min={0} max={patternOrder.length - 1} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Pattern" value={patternOrder[displayPositionIndex] ?? currentPatternIndex} onChange={handlePatternChange} min={0} max={patterns.length - 1} />
                </div>
                {more.wrap(
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput
                    label="Rows"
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
                </div>)}
                {ownTransport && (
                  <div className="ft2-section ft2-col-3">
                    <FT2NumericInput label="Row" value={gtRow} onChange={(row) => useGTUltraStore.getState().setCursor({ row })} min={0} max={gtLastRowIndex} />
                  </div>
                )}
                </CalmGroup>
                {more.wrap(
                <div className="ft2-section ft2-col-4">
                  <FT2NumericInput label="Edit Step" value={editStep} onChange={setEditStep} min={0} max={16} />
                </div>)}
                <CalmGroup label="Tempo" flat hideLabel>
                {more.wrap(
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Speed" value={speed} onChange={setSpeed} min={1} max={31} />
                </div>)}
                <div className="ft2-section ft2-col-2">
                  <FT2NumericInput label="BPM" value={bpm} onChange={setBPM} min={32} max={255} throttleMs={50} />
                </div>
                {more.wrap(<div className="ft2-section shrink-0"><TapTempoButton /></div>)}
                </CalmGroup>
                {more.wrap(<>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Song Len" value={songLength} onChange={handleSongLengthChange} min={1} max={256} />
                </div>
                <div className="ft2-section ft2-col-3">
                  <FT2NumericInput label="Channels" value={channelCount} onChange={handleChannelCountChange} min={channelCountIsFixed() ? channelCount : MIN_CHANNELS} max={channelCountIsFixed() ? channelCount : MAX_CHANNELS} />
                </div>
                </>)}
                <FT2SubsongInput className="ft2-section ft2-col-3" />
                <CalmGroup label="Instrument" flat hideLabel>
                    <div className="ft2-section">
                  <InstrumentSelector />
                </div>
                </CalmGroup>
                {more.button}
              </div>
            </div>
          </div>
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

    </div>
  );
});
