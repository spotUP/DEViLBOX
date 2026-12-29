/**
 * DJDeck - Single deck panel containing all per-deck controls.
 *
 * Used twice in DJView: once for Deck A (left), once for Deck B (right).
 * Layout mirrors between A (left-aligned) and B (right-aligned).
 */

import React, { useEffect, useRef, useCallback, useState } from 'react';
import { useDJStore } from '@/stores/useDJStore';
import { getDJEngine } from '@/engine/dj/DJEngine';
import { setDeckRepitchLock } from '@/engine/dj/DJActions';
import { openDeckTrack } from '@/lib/song/openSong';
import { detectBPM } from '@/engine/dj/DJBeatDetector';
import { cacheSong } from '@/engine/dj/DJSongCache';
import { isAudioFile } from '@/lib/audioFileUtils';
import { notify } from '@stores/useNotificationStore';
import { isUADEFormat } from '@/lib/import/formats/UADEParser';
import { loadUADEToDeck } from '@/engine/dj/DJUADEPrerender';
import { getDJPipeline } from '@/engine/dj/DJPipeline';
import { loadRenderToDeck } from '@/engine/dj/DJTrackLoader';
import { SidewaysDeck } from './SidewaysDeck';
import { DeckTransport } from './DeckTransport';
import { DeckPitchSlider } from './DeckPitchSlider';
import { DeckNudge } from './DeckNudge';
import { DeckTrackInfo } from './DeckTrackInfo';
import { DeckTrackOverview } from './DeckTrackOverview';
import { DeckVisualizer } from './DeckVisualizer';
import { DeckTurntable } from './DeckTurntable';
import { DeckCssTurntable } from './DeckCssTurntable';
import { DeckCScratchLanes } from './DeckCScratchLanes';
import { DeckCScratchOnly } from './DeckCScratchOnly';
import { DeckScopes } from './DeckScopes';
import { DeckBeatGrid } from './DeckBeatGrid';
import { DeckPanelTabs } from './DeckPanelTabs';
import { useDJLayoutContext } from './DJLayoutContext';
// DeckAudioWaveform moved to full-width strip in DJView
import { DeckPatternDisplay } from './DeckPatternDisplay';
import { deckNumber } from '@/lib/deckIdentity';
import { isTd3Drop } from '@/lib/import/td3SidecarDrop';
import { pickCompanionsFromDrop, pickMainFile } from '@/lib/import/companionDrop';
import { companionList } from '@/lib/song/acquireSource';

interface DJDeckProps {
  /** A phone held sideways: SidewaysDeck draws the deck, everything else of it stays as it is. */
  sideways?: boolean;
  /** With `sideways`: the phone is held upright, and SidewaysDeck draws its compact deck. */
  upright?: boolean;
  onSwapDeck?: () => void;
  deckId: 'A' | 'B' | 'C';
}

export const DJDeck: React.FC<DJDeckProps> = ({ deckId, sideways = false, upright = false, onSwapDeck }) => {
  const layout = useDJLayoutContext();
  const [isDragOver, setIsDragOver] = useState(false);
  const [isLoadingDrop, setIsLoadingDrop] = useState(false);
  const [vizResetKey, setVizResetKey] = useState(0);
  const dragCountRef = useRef(0);
  const deckViewMode = useDJStore((s) => s.deckViewMode);
  const hasFileLoaded = useDJStore((s) => !!s.decks[deckId].fileName);
  // A song that still renders but already has audio on the deck can be played: no overlay over it.
  const playsWhileRendering = useDJStore((s) => {
    const { analysisState, waveformPeaks } = s.decks[deckId];
    return (analysisState === 'rendering' || analysisState === 'analyzing') && !!waveformPeaks?.length;
  });
  const hasPatternData = useDJStore((s) => s.decks[deckId].totalPositions > 0);
  const hasAudioWaveform = useDJStore((s) => {
    const peaks = s.decks[deckId].waveformPeaks;
    return !!(peaks && peaks.length > 0);
  });

  // Subscribe to repitchLock changes and push to the engine.
  useEffect(() => {
    const unsubscribe = useDJStore.subscribe(
      (state) => state.decks[deckId].repitchLock,
      (next) => { setDeckRepitchLock(deckId, next); },
    );
    return unsubscribe;
  }, [deckId]);

  // ── fx-target channels → deck channel taps on the dub bus ──────────
  //
  // When the DJ picks channels in FX mode, we eagerly open a
  // per-channel tap on the deck's replayer and register it with the
  // dub bus. This avoids first-fire latency — by the time the DJ
  // presses a DUB pad the tap is already live. When the set shrinks
  // or empties, we dispose the tap + unregister from the bus.
  //
  // The bus itself lives inside DrumPadEngine (global singleton); we
  // reach it through a dynamic import so this file doesn't acquire a
  // hard dep on the dub subsystem.
  useEffect(() => {
    // live map of ch → source disposer
    const openTaps = new Map<number, { dispose(): void }>();
    let disposed = false;

    const syncTaps = async () => {
      if (disposed) return;
      try {
        const [{ getDJEngine: getEng }, dubModule] = await Promise.all([
          import('@/engine/dj/DJEngine'),
          import('@/hooks/drumpad/useMIDIPadRouting'),
        ]);
        const bus = dubModule.getDrumPadEngine()?.getDubBus();
        const deck = getEng().getDeck(deckId);
        if (!bus || !deck) return;

        const wanted = useDJStore.getState().decks[deckId].fxTargetChannels;

        // Close taps no longer in the wanted set.
        for (const [ch, src] of openTaps) {
          if (!wanted.has(ch)) {
            try { bus.unregisterDeckChannelTap(deckId, ch); } catch { /* ok */ }
            try { src.dispose(); } catch { /* ok */ }
            openTaps.delete(ch);
          }
        }

        // Open taps newly in the set.
        for (const ch of wanted) {
          if (openTaps.has(ch)) continue;
          const tap = deck.openChannelTap(ch);
          if (!tap) continue; // audio mode or out-of-range
          try {
            bus.registerDeckChannelTap(deckId, ch, tap.output);
            openTaps.set(ch, tap);
          } catch (e) {
            console.warn(`[DJDeck] registerDeckChannelTap(${deckId}:${ch}) failed:`, e);
            try { tap.dispose(); } catch { /* ok */ }
          }
        }

        // Per-channel EQ/filter routing. enableChannelFX is incremental
        // (grows/shrinks internally based on the wanted set), disable
        // tears down all chains. Called on every change so the set
        // stays in sync with the UI.
        if (wanted.size > 0) {
          deck.enableChannelFX([...wanted]);
        } else {
          deck.disableChannelFX();
        }
      } catch { /* bus not ready yet — retry on next change */ }
    };

    void syncTaps();
    const unsubscribe = useDJStore.subscribe(
      (state) => state.decks[deckId].fxTargetChannels,
      () => { void syncTaps(); },
    );

    return () => {
      disposed = true;
      unsubscribe();
      // Tear down everything we opened.
      for (const [ch, src] of openTaps) {
        try {
          void import('@/hooks/drumpad/useMIDIPadRouting').then(m => {
            m.getDrumPadEngine()?.getDubBus()?.unregisterDeckChannelTap(deckId, ch);
          }).catch(() => { /* module never loaded: no tap to close */ });
        } catch { /* ok */ }
        try { src.dispose(); } catch { /* ok */ }
      }
      openTaps.clear();
      // Tear down the per-channel FX chain too — the deck may keep
      // playing in the background if the DJ view un-mounts (e.g. user
      // switches views mid-set) and we don't want dangling FX chains.
      try {
        // Caught: this import runs on unmount, so a failed load (a test worker closing mid-load) must not go unhandled.
        void import('@/engine/dj/DJEngine').then(({ getDJEngine: getEng }) => {
          try { getEng().getDeck(deckId).disableChannelFX(); } catch { /* ok */ }
        }).catch(() => { /* engine never loaded: no channel FX to tear down */ });
      } catch { /* ok */ }
    };
  }, [deckId]);

  // ── Stem dub send routing ─────────────────────────────────────────────────
  //
  // Mirrors the channel-tap effect above but routes individual stem GainNodes
  // into the dub bus as continuous sends. When the user toggles a stem's DUB
  // button, the stem audio feeds the echo/spring/etc. chain live.
  useEffect(() => {
    const openStemTaps = new Map<string, { dispose(): void }>();
    let disposed = false;

    const syncStemTaps = async () => {
      if (disposed) return;
      try {
        const [{ getDJEngine: getEng }, dubModule] = await Promise.all([
          import('@/engine/dj/DJEngine'),
          import('@/hooks/drumpad/useMIDIPadRouting'),
        ]);
        const bus = dubModule.getDrumPadEngine()?.getDubBus();
        const deck = getEng().getDeck(deckId);
        if (!bus || !deck) return;

        const { stemDubSends, stemMode, stemsAvailable } = useDJStore.getState().decks[deckId];

        // If not in stem mode or no stems, close all taps
        if (!stemMode || !stemsAvailable) {
          for (const [name, src] of openStemTaps) {
            try { bus.unregisterDeckStemTap(deckId, name); } catch { /* ok */ }
            try { src.dispose(); } catch { /* ok */ }
          }
          openStemTaps.clear();
          return;
        }

        // Close taps no longer wanted
        for (const [name, src] of openStemTaps) {
          if (!stemDubSends[name]) {
            try { bus.unregisterDeckStemTap(deckId, name); } catch { /* ok */ }
            try { src.dispose(); } catch { /* ok */ }
            openStemTaps.delete(name);
          }
        }

        // Open newly wanted taps
        for (const [name, enabled] of Object.entries(stemDubSends)) {
          if (!enabled || openStemTaps.has(name)) continue;
          const tap = deck.openStemTap(name);
          if (!tap) continue;
          try {
            bus.registerDeckStemTap(deckId, name, tap.output);
            openStemTaps.set(name, tap);
          } catch (e) {
            console.warn(`[DJDeck] registerDeckStemTap(${deckId}:${name}) failed:`, e);
            try { tap.dispose(); } catch { /* ok */ }
          }
        }
      } catch { /* bus/engine not ready yet */ }
    };

    void syncStemTaps();
    const unsubscribe = useDJStore.subscribe(
      (state) => ({
        stemDubSends: state.decks[deckId].stemDubSends,
        stemMode: state.decks[deckId].stemMode,
        stemsAvailable: state.decks[deckId].stemsAvailable,
      }),
      () => { void syncStemTaps(); },
      { equalityFn: (a, b) => a.stemDubSends === b.stemDubSends && a.stemMode === b.stemMode && a.stemsAvailable === b.stemsAvailable },
    );

    return () => {
      disposed = true;
      unsubscribe();
      for (const [name, src] of openStemTaps) {
        try {
          void import('@/hooks/drumpad/useMIDIPadRouting').then(m => {
            m.getDrumPadEngine()?.getDubBus()?.unregisterDeckStemTap(deckId, name);
          }).catch(() => { /* module never loaded: no tap to close */ });
        } catch { /* ok */ }
        try { src.dispose(); } catch { /* ok */ }
      }
      openStemTaps.clear();
    };
  }, [deckId]);
  useEffect(() => {
    try {
      const engine = getDJEngine();
      const deck = engine.getDeck(deckId);

      deck.replayer.onRowChange = (_row, _pattern, _position) => {
        // Position updates handled by RAF polling above
      };

      deck.replayer.onSongEnd = () => {
        useDJStore.getState().setDeckPlaying(deckId, false);
      };
    } catch {
      // Engine might not be initialized yet
    }
  }, [deckId]);

  // ── Drag-and-drop: load file directly to this deck ────────────────────────
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current++;
    if (e.dataTransfer.items && Array.from(e.dataTransfer.items).some(i => i.kind === 'file')) {
      setIsDragOver(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current--;
    if (dragCountRef.current === 0) setIsDragOver(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    dragCountRef.current = 0;

    const dropped = Array.from(e.dataTransfer.files);
    const file = dropped.length > 1 ? (await pickMainFile(dropped)) ?? dropped[0] : dropped[0];
    if (!file) return;

    setVizResetKey((k) => k + 1);
    setIsLoadingDrop(true);
    try {
      const engine = getDJEngine();

      // TD-3 pattern files → route to import dialog (not a DJ-playable format)
      if (await isTd3Drop(file)) {
        const { useUIStore } = await import('@stores/useUIStore');
        useUIStore.getState().setPendingTD3File(file);
        return;
      }

      if (isAudioFile(file.name)) {
        // Audio file mode (MP3, WAV, FLAC, etc.)
        const buffer = await file.arrayBuffer();
        // A WAV dropped on Deck C is also its scratch phrase (R5): the demo's word cues, scratched by the routine
        if (deckId === 'C' && /\.wav$/i.test(file.name)) {
          try {
            const { loadDeckCPhrase } = await import('@/engine/dj/scratch/autoScratchRuntime');
            const phrase = loadDeckCPhrase(buffer.slice(0), file.name);
            notify.success(`Scratch phrase: ${phrase.name}`);
          } catch (err) {
            notify.error(`Scratch phrase not loaded: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        const info = await engine.loadAudioToDeck(deckId, buffer, file.name);

        // Switch to turntable view for audio files
        useDJStore.getState().setDeckViewMode('vinyl');

        // Try to parse Serato metadata (cue points, beatgrid, BPM)
        let seratoBPM = 0;
        let seratoCues: import('@/lib/serato/seratoMetadata').SeratoCuePoint[] = [];
        let seratoLoops: import('@/lib/serato/seratoMetadata').SeratoLoop[] = [];
        let seratoBeatGrid: import('@/lib/serato/seratoMetadata').SeratoBeatMarker[] = [];
        let seratoKey: string | null = null;
        try {
          const { readSeratoMetadata } = await import('@/lib/serato/seratoMetadata');
          const meta = readSeratoMetadata(buffer);
          seratoBPM = meta.bpm ?? 0;
          seratoCues = meta.cuePoints;
          seratoLoops = meta.loops;
          seratoBeatGrid = meta.beatGrid;
          seratoKey = meta.key;
        } catch { /* Not a Serato-analyzed file */ }

        useDJStore.getState().setDeckState(deckId, {
          fileName: file.name,
          trackName: file.name.replace(/\.[^.]+$/, ''),
          detectedBPM: seratoBPM,
          effectiveBPM: seratoBPM,
          totalPositions: 0,
          songPos: 0,
          pattPos: 0,
          elapsedMs: 0,
          isPlaying: false,
          playbackMode: 'audio',
          durationMs: info.duration * 1000,
          audioPosition: 0,
          waveformPeaks: info.waveformPeaks,
          seratoCuePoints: seratoCues,
          seratoLoops: seratoLoops,
          seratoBeatGrid: seratoBeatGrid,
          seratoKey: seratoKey,
        });
        return;
      }

      // A two-file song (mdat.* + smpl.*) dropped as a pair
      const picked = pickCompanionsFromDrop(file, dropped.filter((f) => f !== file)).files;
      const companions = new Map(await Promise.all(picked.map(async (p) => [p.key, await p.file.arrayBuffer()] as const)));
      if (isUADEFormat(file.name)) {
        // UADE format — use dedicated pre-render path
        const moduleBuffer = await file.arrayBuffer();
        await loadUADEToDeck(engine, deckId, moduleBuffer, file.name, true, undefined, undefined, undefined, companionList(companions));
        useDJStore.getState().setDeckViewMode('visualizer');
      } else {
        // Non-UADE tracker module (XM/IT/S3M/etc.)
        const { song, bytes: moduleBuffer } = await openDeckTrack({ kind: 'file', file, companions }, deckId);
        cacheSong(file.name, song);
        const bpmResult = detectBPM(song);

        useDJStore.getState().setDeckState(deckId, {
          fileName: file.name,
          trackName: song.name || file.name,
          detectedBPM: bpmResult.bpm,
          effectiveBPM: bpmResult.bpm,
          analysisState: 'rendering',
          isPlaying: false,
          totalPositions: song.songLength,
        });

        try {
          const result = await getDJPipeline().loadOrEnqueue(moduleBuffer, file.name, deckId, 'high', companionList(companions));
          await loadRenderToDeck(engine, deckId, result, { fileName: file.name, trackName: song.name || file.name, song, interimBpm: bpmResult.bpm });
          useDJStore.getState().setDeckViewMode('visualizer');
        } catch (err) {
          console.error(`[DJDeck] Pipeline failed:`, err);
        }
      }
    } catch (err) {
      console.error(`[DJDeck] Failed to load ${file.name} to deck ${deckId}:`, err);
      notify.error(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingDrop(false);
    }
  }, [deckId]);

  // Deck C is the scratch deck until a human loads a track on it (then it is a full track deck)
  const scratchOnly = deckId === 'C' && !hasFileLoaded;
  const isB = deckId === 'B';
  const focused = useDJStore((s) => s.djFocusDeck === deckId);
  const focusDeck = useCallback(() => useDJStore.getState().setDjFocusDeck(deckId), [deckId]);
  const deckNum = deckNumber(deckId);
  const deckColor = deckId === 'A' ? 'text-deck-a' : deckId === 'B' ? 'text-deck-b' : 'text-deck-c';
  const deckBorderColor = deckId === 'A' ? 'border-deck-a/30' : deckId === 'B' ? 'border-deck-b/30' : 'border-deck-c/30';
  const deckHighlight = deckId === 'A' ? 'border-deck-a/60' : deckId === 'B' ? 'border-deck-b/60' : 'border-deck-c/60';

  return (
    <div
      className={`relative flex flex-col bg-dark-bg rounded-lg border min-w-0 h-full overflow-hidden transition-all ${
        isDragOver ? deckHighlight : focused ? 'border-accent-primary' : deckBorderColor
      }`}
      onPointerDownCapture={focusDeck}
      style={{ gap: layout.deck.gap, padding: upright ? 2 : layout.deck.padding }}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      data-dj-deck-drop
    >
      {/* Drop overlay */}
      {isDragOver && (
        <div className="absolute inset-0 z-10 bg-dark-bg/70 rounded-lg flex items-center justify-center pointer-events-none">
          <div className={`text-lg font-mono font-bold ${deckColor}`}>
            Drop to load Deck {deckNum}
          </div>
        </div>
      )}

      {/* Loading overlay */}
      {isLoadingDrop && !playsWhileRendering && (
        <div className="absolute inset-0 z-10 bg-dark-bg/70 rounded-lg flex items-center justify-center pointer-events-none">
          <div className={`text-sm font-mono ${deckColor} animate-pulse`}>Loading...</div>
        </div>
      )}

      {sideways ? (
        <SidewaysDeck deckId={deckId} onSwapDeck={onSwapDeck} upright={upright} />
      ) : scratchOnly ? (
        <DeckCScratchOnly deckNum={deckNum} deckColor={deckColor} />
      ) : (
        <>
      {/* Deck header + scopes + turntable */}
      <div className="flex items-start gap-2" data-dj-band="header" data-dj-budget={layout.budgets.header}>
        <div className="flex-1 min-w-0 overflow-hidden">
          <div data-ui="print" className={`text-xs font-mono font-bold tracking-[0.3em] uppercase ${deckColor} opacity-60 mb-1`}>
            Deck {deckNum}
          </div>
          <DeckScopes deckId={deckId} size={layout.deck.scope} />
          <DeckTrackInfo deckId={deckId} />
        </div>
        {deckViewMode === 'visualizer' && <DeckTurntable deckId={deckId} />}
      </div>

      {/* Track overview bar — hidden when combined audio waveform is showing */}
      {!hasAudioWaveform && (
        <div className="relative" data-dj-band="overview" data-dj-budget={layout.budgets.overview}>
          <DeckTrackOverview deckId={deckId} />
          <DeckBeatGrid deckId={deckId} />
        </div>
      )}

      {/* Waveform moved to full-width strip at top of DJView */}

      {/* Deck C: the Auto Scratch strokes' crossfader and slip (D1) */}
      {deckId === 'C' && (
        <div data-dj-band="lanes" data-dj-budget={layout.budgets.lanes}>
          <DeckCScratchLanes />
        </div>
      )}

      {/* Main controls area: pattern display / vinyl + pitch slider */}
      <div className={`flex gap-2 flex-1 min-h-0 ${isB ? 'flex-row-reverse' : ''}`}>
        {/* Pattern display / Visualizer / Vinyl */}
        {/* D1: below the pattern view's minimum height the area is not drawn at all (no sliver) */}
        {layout.deck.showPattern[deckId === 'C' ? 'trackC' : 'track'] && (
        <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center relative" data-dj-band="pattern">
          {deckViewMode === 'vinyl' ? (
            <DeckCssTurntable deckId={deckId} />
          ) : hasFileLoaded && (hasPatternData || hasAudioWaveform) ? (
            <DeckVisualizer deckId={deckId} resetKey={vizResetKey} />
          ) : null}

          {/* Pattern overlay (tracker modules) or oscilloscope (audio-only tracks) */}
          {deckViewMode !== 'visualizer' && hasFileLoaded && (hasPatternData || hasAudioWaveform) && (
            <div className="absolute inset-0 pointer-events-none" style={{ opacity: hasPatternData ? 0.55 : 0.7 }}>
              <DeckPatternDisplay deckId={deckId} />
            </div>
          )}
        </div>
        )}

        {/* Pitch slider */}
        <div className="flex-shrink-0 self-stretch">
          <DeckPitchSlider deckId={deckId} />
        </div>
      </div>

      {/* Transport + Nudge (loop, quantize and slip live in the Loop & Cue tab) */}
      <div className="flex items-center gap-2 flex-wrap" data-dj-band="transport">
        <DeckTransport deckId={deckId} />
        <DeckNudge deckId={deckId} />
      </div>

      {/* Lower panel: Pads | Scratch | Loop & Cue | Mix */}
      <DeckPanelTabs deckId={deckId} />
        </>
      )}
    </div>
  );
};
