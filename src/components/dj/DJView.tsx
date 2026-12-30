/**
 * DJView - Main DJ mixing interface
 *
 * Layout: Deck A (left) | Mixer (center) | Deck B (right)
 * Inspired by Pioneer DJM-900 hardware mixer aesthetic.
 */

import { usePanelMoved } from '@stores/useDockLayoutStore';
import { DockSlot } from '@components/layout/dock/DockHost';
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useDJStore } from '@/stores/useDJStore';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { useShallow } from 'zustand/react/shallow';
import { getDJEngine, disposeDJEngine, loadChannelScopeRerender } from '@/engine/dj/DJEngine';
import { reanalyzeOutdatedTracks } from '@/engine/dj/DJPlaylistAnalyzer';
import { clearSongCache } from '@/engine/dj/DJSongCache';
import type { DJEngine } from '@/engine/dj/DJEngine';
import { useTransportStore } from '@/stores';
import { useUIStore } from '@/stores/useUIStore';
import { useAudioStore } from '@/stores/useAudioStore';
import { getToneEngine } from '@/engine/ToneEngine';
import { masterTuningRatio } from '@/engine/masterTuning';
import { handOverToDJ } from '@/lib/playback/oneProgrammeAtATime';
import { DJDeck } from './DJDeck';
import { AnchoredPopover } from '@components/ui/AnchoredPopover';
import { DJLayoutContext } from './DJLayoutContext';
import { TabStrip, type TabStripTab } from '@components/ui/TabStrip';
import type { DJRegionTab } from '@/stores/useDJStore';
import { DJSetBrowser } from './DJSetBrowser';
import { useDJLayout } from '@/hooks/dj/useDJLayout';
import { Button } from '@components/ui/Button';
import { MoreHorizontal, PanelsTopLeft } from 'lucide-react';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { DropdownButton } from '@components/common/ContextMenu';
import { usePanelsMenuItems } from '@components/layout/dock/usePanelsMenuItems';
import { DJMixer } from './DJMixer';
import { DJCratePanel } from './DJCratePanel';
import { DJPlaylistModal } from './DJPlaylistModal';
import { DJFxQuickPresets } from './DJFxQuickPresets';
import { DJControllerSelector } from './DJControllerSelector';
import { DJAutoDJPanel } from './DJAutoDJPanel';
import { AutoDubPanel } from '@components/dub/AutoDubPanel';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { DJAutoMixNowButton } from './DJAutoMixNowButton';
import { DJVocoderControl } from './DJVocoderControl';
import { DJRemoteControlButton } from './DJRemoteControlButton';
import { DeckAudioWaveform } from './DeckAudioWaveform';
import { getPhaseInfo, heardDeckBpm } from '@/engine/dj/DJAutoSync';
import { useDJKeyboardHandler } from './DJKeyboardHandler';
import type { SeratoTrack } from '@/lib/serato';
import { getDJPipeline } from '@/engine/dj/DJPipeline';
import { loadRenderToDeck } from '@/engine/dj/DJTrackLoader';
import { useDeckStateSync } from '@/hooks/dj/useDeckStateSync';
import { useDJHealth } from '@/hooks/dj/useDJHealth';
import type { DeckId } from '@/engine/dj/DeckEngine';
import { onNextBeat } from '@/engine/dj/DJAutoSync';
import { CustomSelect } from '@components/common/CustomSelect';
import { CalmGroup, useCalmLayout, useMoreControls } from '@components/ui/CalmLayout';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { BottomSheet } from '@components/ui/BottomSheet';
import { SidewaysMixer, UprightDeckMixer } from './SidewaysDeck';
import { DockZone } from '@components/layout/dock/DockZone';
import './djDawLook.css';

// Look prototype switch, read once per page load like ?quiet: ?djLook=daw (styles in djDawLook.css).
const DJ_LOOK = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('djLook');

/** Headless bridge — polls engine state and updates the store for one deck. */
function DeckStateSyncBridge({ deckId }: { deckId: DeckId }) {
  useDeckStateSync(deckId);
  return null;
}

// Lazy-load heavy 3D components to avoid bloating the main DJ bundle
const DJ3DOverlay = React.lazy(() => import('./DJ3DOverlay').then(m => ({ default: m.DJ3DOverlay })));


// ============================================================================
// MAIN DJ VIEW
// ============================================================================

interface DJViewProps {
  onShowDrumpads?: () => void;
}

const REGION_TABS: ReadonlyArray<TabStripTab<DJRegionTab>> = [
  { id: 'A', label: 'Deck A' },
  { id: 'mixer', label: 'Mixer' },
  { id: 'B', label: 'Deck B' },
  { id: 'C', label: 'Deck C' },
];

/** A phone: no More button of the calm layout in the bar, and nothing of the bar held back. */
const PHONE_MORE = { button: null, wrap: (children: React.ReactNode) => children };

/**
 * The phone's playlist page: from the lower edge of the DJ bar down. The edge is measured, not a number: the bar
 * is 49 px on a plain screen and higher under a notch, and with a fixed 53 a strip of the deck showed between.
 * Held sideways there is no such bar and the page takes the whole view; its own X closes it.
 */
const PlaylistPageFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const bar = ref.current?.parentElement?.querySelector<HTMLElement>('[data-upright-dj-bar]');
      setTop(bar ? bar.offsetTop + bar.offsetHeight : 0);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return <div ref={ref} data-playlist-page-frame="" className="absolute inset-x-0 bottom-0 z-[99990]" style={{ top }}>{children}</div>;
};

export const DJView: React.FC<DJViewProps> = ({ onShowDrumpads: _onShowDrumpads }) => {
  const djViewRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const layout = useDJLayout(djViewRef, topBarRef);
  const engineRef = useRef<DJEngine | null>(null);
  const { deckViewMode, thirdDeckActive, autoDJEnabled } = useDJStore(
    useShallow((s) => ({
      deckViewMode: s.deckViewMode,
      thirdDeckActive: s.thirdDeckActive,
      autoDJEnabled: s.autoDJEnabled,
    })),
  );
  const layoutFrame = useUIStore((s) => s.djLayoutFrame);
  // A debug frame (MCP set_dj_layout_frame) must not outlive the DJ view.
  useEffect(() => () => useUIStore.getState().setDjLayoutFrame(null), []);
  const setDJModeActive = useDJStore((s) => s.setDJModeActive);
  const setThirdDeckActive = useDJStore((s) => s.setThirdDeckActive);
  const regionTab = useDJStore((s) => s.djRegionTab);
  const setRegionTab = useDJStore((s) => s.setDJRegionTab);
  // Deck C's tab goes with the third deck; a remembered 'C' falls back to Deck A.
  const shownRegion: DJRegionTab = regionTab === 'C' && !thirdDeckActive ? 'A' : regionTab;
  // Hidden, not unmounted: a deck keeps its engine bindings and scroll while another tab shows.
  const regionHidden = (id: DJRegionTab): string => (layout.regionTabs && id !== shownRegion ? ' hidden' : '');
  const [showCrate, setShowCrate] = useState(false);
  // Modern Dark only: labelled groups, rarely used controls behind More.
  const calmMore = useMoreControls();
  const calm = useCalmLayout();
  // A phone held sideways: decks and mixer in one view, this bar behind More, the full mixer in a sheet.
  const { isPhone, width: screenWidth, height: screenHeight } = useResponsiveSafe();
  const sideways = isPhone && screenWidth > screenHeight;
  // Held upright: a row of four buttons, both decks compact, filter and volume knobs and the crossfader.
  const upright = isPhone && !sideways;
  // Either way up a phone has this bar as a box behind its More button, with all of it shown.
  const more = isPhone ? PHONE_MORE : calmMore;
  const loudnessEntry = useMobilePanelStore((s) => s.panels.find((panel) => panel.id === 'loudness'));
  const [showMore, setShowMore] = useState(false);
  const [showMixer, setShowMixer] = useState(false);
  const [rightDeckC, setRightDeckC] = useState(false);
  const rightDeck = rightDeckC && thirdDeckActive ? 'C' : 'B';
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [showAutoDJ, setShowAutoDJ] = useState(false);
  const crateMoved = usePanelMoved('dj', 'dj-crate');
  const djPanelsMenuItems = usePanelsMenuItems('dj');
  const autoDjMoved = usePanelMoved('dj', 'dj-auto-dj');
  const closeAutoDj = () => { setShowAutoDJ(false); setShowCrate(false); };
  const autoDjPanel = (
    <ResponsivePanel id="dj-auto-dj" title="Auto DJ" phone="keep" onClose={closeAutoDj} homeSlot="home:dj-auto-dj">
      <DJAutoDJPanel onClose={closeAutoDj} />
    </ResponsivePanel>
  );
  const autoDJBtnRef = useRef<HTMLButtonElement>(null);
  const dubBusEnabledDJ = useDrumPadStore((s) => s.dubBus.enabled);
  const activePlaylistName = useDJPlaylistStore((s) => {
    const p = s.playlists.find((pl) => pl.id === s.activePlaylistId);
    return p?.name ?? null;
  });
  const health = useDJHealth();

  // Sync status: poll phase alignment between decks at 10Hz with hysteresis
  // Uses a rolling average to avoid flickering between green/yellow/red
  const [syncDriftMs, setSyncDriftMs] = useState<number | null>(null);
  const driftHistoryRef = useRef<number[]>([]);
  const prevDriftRef = useRef<number | null>(null);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden) return;
      const s = useDJStore.getState();
      if (!s.decks.A.isPlaying || !s.decks.B.isPlaying || !s.decks.A.beatGrid || !s.decks.B.beatGrid) {
        if (prevDriftRef.current !== null) {
          prevDriftRef.current = null;
          setSyncDriftMs(null);
        }
        driftHistoryRef.current = [];
        return;
      }
      try {
        const phaseA = getPhaseInfo('A');
        const phaseB = getPhaseInfo('B');
        if (!phaseA || !phaseB) {
          if (prevDriftRef.current !== null) { prevDriftRef.current = null; setSyncDriftMs(null); }
          return;
        }
        let phaseDiff = Math.abs(phaseA.beatPhase - phaseB.beatPhase);
        if (phaseDiff > 0.5) phaseDiff = 1 - phaseDiff;
        const beatPeriodMs = (60 / (heardDeckBpm(s.decks.A) || 120)) * 1000;
        const rawDrift = Math.round(phaseDiff * beatPeriodMs);

        // Rolling average of last 10 samples (1 second) for stable display
        const history = driftHistoryRef.current;
        history.push(rawDrift);
        if (history.length > 10) history.shift();
        const avgDrift = Math.round(history.reduce((a, b) => a + b, 0) / history.length);

        // Only setState when value actually changes — avoids 10Hz re-render churn
        if (avgDrift !== prevDriftRef.current) {
          prevDriftRef.current = avgDrift;
          setSyncDriftMs(avgDrift);
        }
      } catch {
        if (prevDriftRef.current !== null) { prevDriftRef.current = null; setSyncDriftMs(null); }
      }
    }, 100);
    return () => clearInterval(timer);
  }, []);

  // Cached tracks rendered before the per-channel scopes existed gain them in the
  // background (low priority, once per session). Delayed so it never competes with the view's own boot.
  // Then playlist rows analysed before the current DJ_ANALYSIS_VERSION are analysed
  // again, one at a time on the same LOW-priority queue (reanalyzeOutdatedTracks).
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void loadChannelScopeRerender().then((m) => m.rerenderPlaylistChannelScopes()).catch(() => {})
        .then(() => (abort.signal.aborted ? 0 : reanalyzeOutdatedTracks({ signal: abort.signal })))
        .catch((err) => console.warn('[DJView] Background re-analysis failed:', err));
    }, 15_000);
    return () => { clearTimeout(timer); abort.abort(); };
  }, []);

  // Initialize DJEngine on mount, silence tracker + dispose on unmount
  useEffect(() => {
    // Entering the DJ view never stops the tracker (owner decision 2026-10-10:
    // one programme at a time, and a view switch alone changes nothing). The
    // tracker's global pitch/rate would leak into DJ audio (wrong speed), so it
    // is reset here when the tracker is silent; when it is playing, the reset
    // happens when a deck starts and takes the output (handOverToDJ).
    if (!useTransportStore.getState().isPlaying) void handOverToDJ();

    // Ensure AudioContext is running (browser may have suspended it)
    void Tone.start().catch(() => { /* needs user gesture — togglePlay will retry */ });

    engineRef.current = getDJEngine();
    setDJModeActive(true);

    // Push DJ knob labels to the MIDI controller's LCD (Akai MPK Mini etc.)
    import('@/stores/useMIDIStore').then(({ refreshDJKnobLabels }) => {
      refreshDJKnobLabels();
    });

    return () => {
      // Keep DJ audio alive when navigating to companion views (drumpad/vj)
      // or when auto DJ is actively running (must never be interrupted)
      const nextView = useUIStore.getState().activeView;
      const { autoDJEnabled, autoDJStatus, decks } = useDJStore.getState();
      const autoDJActive = autoDJEnabled && autoDJStatus !== 'idle';
      const anyDeckPlaying = decks.A.isPlaying || decks.B.isPlaying || decks.C.isPlaying;
      const keepAudio = nextView === 'drumpad' || nextView === 'vj' || autoDJActive || anyDeckPlaying;

      if (!keepAudio) {
        setDJModeActive(false);
        disposeDJEngine();
        clearSongCache();
      }
      engineRef.current = null;

      // Reset global audio state that DJ mode may have left stale.
      // ToneEngine globals affect ALL sample playback rates and synth detune;
      // if not reset here, the tracker view plays at wrong pitch/BPM.
      if (!keepAudio) {
        const engine = getToneEngine();
        engine.setGlobalPlaybackRate(masterTuningRatio());
        engine.setGlobalDetune(0);
        engine.releaseAll();

        // Reset transport store pitch display
        useTransportStore.getState().setGlobalPitch(0);
      }
    };
  }, [setDJModeActive]);

  // Subscribe to PFL changes and route to engine
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const unsubscribePFLA = useDJStore.subscribe(
      (s) => s.decks.A.pflEnabled,
      (enabled) => engine.mixer.setPFL('A', enabled)
    );

    const unsubscribePFLB = useDJStore.subscribe(
      (s) => s.decks.B.pflEnabled,
      (enabled) => engine.mixer.setPFL('B', enabled)
    );

    const unsubscribePFLC = useDJStore.subscribe(
      (s) => s.decks.C.pflEnabled,
      (enabled) => engine.mixer.setPFL('C', enabled)
    );

    const unsubscribeCueVolume = useDJStore.subscribe(
      (s) => s.cueVolume,
      (volume) => engine.cueEngine.setCueVolume(volume)
    );

    const unsubscribeCueMix = useDJStore.subscribe(
      (s) => s.cueMix,
      (mix) => engine.cueEngine.setCueMix(mix)
    );

    const unsubscribeCueDevice = useDJStore.subscribe(
      (s) => s.cueDeviceId,
      // A cleared device silences the cue output (setCueDevice(null)).
      (deviceId) => { void engine.cueEngine.setCueDevice(deviceId); }
    );

    // Push the PERSISTED cue device to the engine on mount. zustand
    // .subscribe only fires on subsequent changes — without this, a
    // returning user whose cueDeviceId was already in localStorage got
    // no cue audio routed to their headphones until they re-opened the
    // setup dialog and re-picked the device. Modland preview via the
    // cue bus was silent because of this.
    const initialCueDevice = useDJStore.getState().cueDeviceId;
    if (initialCueDevice) {
      void engine.cueEngine.setCueDevice(initialCueDevice);
    }

    return () => {
      unsubscribePFLA();
      unsubscribePFLB();
      unsubscribePFLC();
      unsubscribeCueVolume();
      unsubscribeCueMix();
      unsubscribeCueDevice();
    };
  }, []);

  // DJ keyboard shortcuts
  useDJKeyboardHandler();

  // ── Sync master FX presets to DJ mixer ──────────────────────────────────
  // When user selects an FX preset via DJFxQuickPresets or EffectsEditor,
  // useAudioStore.masterEffects updates. We watch that and rebuild the DJ mixer's
  // FX chain (inserted between masterGain and limiter).
  const masterEffects = useAudioStore((s) => s.masterEffects);
  const masterEffectsBypassed = useAudioStore((s) => s.masterEffectsBypassed);
  const masterEffectsKey = useMemo(
    () => `${masterEffectsBypassed ? 'bypassed' : 'on'}#` + masterEffects.map(e => `${e.id}:${e.enabled}:${e.type}:${(e.selectedChannels ?? []).join(',')}`).join('|'),
    [masterEffects, masterEffectsBypassed]
  );
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    // Sync FX changes to the next beat of the active deck for tight timing.
    // If no deck is playing, apply immediately.
    const store = useDJStore.getState();
    const activeDeck: DeckId = store.decks.A.isPlaying ? 'A' : store.decks.B.isPlaying ? 'B' : 'A';
    const isPlaying = store.decks.A.isPlaying || store.decks.B.isPlaying;
    if (isPlaying) {
      const cancel = onNextBeat(activeDeck, () => {
        engine.mixer.rebuildMasterEffects(masterEffects);
      });
      return cancel;
    } else {
      engine.mixer.rebuildMasterEffects(masterEffects);
    }
  }, [masterEffectsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-save master FX to the active playlist whenever they change in DJ view.
  // Filter out per-song chains (tagged by DJPerSongFx with "persong-" ids)
  // before persisting — we don't want a transient per-song preset baked
  // into playlist.masterEffects, because that would make:
  //   (a) Auto DJ enable() start every session with the last track's
  //       per-song FX as the baseline,
  //   (b) cloud-saved playlists ship stale per-song chains to other users,
  //   (c) a mid-session cloud restore of the playlist re-apply them as if
  //       they were user-curated.
  // Only manually-applied master FX (from DJFxQuickPresets /
  // EffectsEditor — no persong- prefix) should persist to the playlist.
  const activePlaylistId = useDJPlaylistStore((s) => s.activePlaylistId);
  useEffect(() => {
    if (!activePlaylistId) return;
    const isPerSongOnly =
      masterEffects.length > 0 &&
      masterEffects.every((e) => e.id?.startsWith('persong-'));
    const toSave = isPerSongOnly ? [] : masterEffects;
    useDJPlaylistStore.getState().setPlaylistMasterEffects(activePlaylistId, toSave);
  }, [masterEffectsKey, activePlaylistId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle loading a Serato track to a deck
  // Detects audio files vs tracker modules, and parses Serato metadata (cue points, beatgrid)
  const handleSeratoTrackLoad = useCallback(async (track: SeratoTrack, deckId: 'A' | 'B' | 'C') => {
    const fs = window.electron?.fs;
    if (!fs) {
      console.warn('[DJView] Electron fs not available for Serato track loading');
      return;
    }

    try {
      const buffer = await fs.readFile(track.filePath);
      const filename = track.filePath.split(/[/\\]/).pop() || track.title;
      const engine = getDJEngine();
      const cacheKey = `serato:${track.filePath}`;

      const { isAudioFile } = await import('@/lib/audioFileUtils');

      if (isAudioFile(filename)) {
        // Audio file mode (MP3, WAV, FLAC, etc.)
        const info = await engine.loadAudioToDeck(deckId, buffer.slice(0), filename);

        // Parse Serato metadata from the file (cue points, beatgrid, BPM)
        const { readSeratoMetadata } = await import('@/lib/serato/seratoMetadata');
        const metadata = readSeratoMetadata(buffer);

        const bpm = metadata.bpm ?? (track.bpm > 0 ? track.bpm : 0);

        useDJStore.getState().setDeckState(deckId, {
          fileName: cacheKey,
          trackName: track.title || filename.replace(/\.[^.]+$/, ''),
          detectedBPM: bpm,
          effectiveBPM: bpm,
          totalPositions: 0,
          songPos: 0,
          pattPos: 0,
          elapsedMs: 0,
          isPlaying: false,
          playbackMode: 'audio',
          durationMs: info.duration * 1000,
          audioPosition: 0,
          waveformPeaks: info.waveformPeaks,
          seratoCuePoints: metadata.cuePoints,
          seratoLoops: metadata.loops,
          seratoBeatGrid: metadata.beatGrid,
          seratoKey: track.key || metadata.key,
        });
      } else {
        // Tracker module mode (MOD, XM, IT, S3M, etc.)
        const { isUADEFormat: checkUADE } = await import('@/lib/import/formats/UADEParser');
        
        if (checkUADE(filename)) {
          // UADE format — use dedicated pre-render path
          const { loadUADEToDeck: loadUADE } = await import('@/engine/dj/DJUADEPrerender');
          await loadUADE(engine, deckId, buffer.slice(0), filename, true, track.bpm > 0 ? track.bpm : undefined, track.title);
          useDJStore.getState().setDeckViewMode('visualizer');
        } else {
          const { openDeckTrack } = await import('@/lib/song/openSong');
          const { detectBPM } = await import('@/engine/dj/DJBeatDetector');
          const { cacheSong } = await import('@/engine/dj/DJSongCache');

          const { song } = await openDeckTrack({ kind: 'bytes', name: filename, bytes: buffer }, deckId);
          const bpmResult = detectBPM(song);

          cacheSong(cacheKey, song);

          useDJStore.getState().setDeckState(deckId, {
            fileName: cacheKey,
            trackName: song.name || track.title || filename,
            detectedBPM: track.bpm > 0 ? track.bpm : bpmResult.bpm,
            effectiveBPM: track.bpm > 0 ? track.bpm : bpmResult.bpm,
            analysisState: 'rendering',
            isPlaying: false,
          });

          const result = await getDJPipeline().loadOrEnqueue(buffer.slice(0), filename, deckId, 'high');
          await loadRenderToDeck(engine, deckId, result, { fileName: cacheKey, trackName: song.name || filename, song, interimBpm: track.bpm > 0 ? track.bpm : bpmResult.bpm });
          useDJStore.getState().setDeckViewMode('visualizer');
        }
      }
    } catch (err) {
      console.error(`[DJView] Failed to load Serato track ${track.title}:`, err);
    }
  }, []);

  return (
    <DJLayoutContext.Provider value={layout}>
    <div
      ref={djViewRef}
      data-dj-view
      data-dock-frame="dj"
      data-dj-look={DJ_LOOK ?? undefined}
      className={`relative flex flex-col ${layout.floor.scroll && !isPhone ? 'overflow-y-auto' : 'overflow-hidden'} ${sideways ? 'safe-area-bottom' : ''} select-none bg-dark-bg font-mono ${layoutFrame ? 'shrink-0' : 'h-full w-full'}`}
      style={layoutFrame ? { width: layoutFrame.width, height: layoutFrame.height, zoom: layoutFrame.zoom } : undefined}
    >
      {/* Audio health indicator — only visible when AudioContext is not running */}
      {health && health.audioContext !== 'running' && (
        <div style={{
          position: 'absolute', top: 4, right: 4, zIndex: 9999,
          padding: '4px 8px', borderRadius: 4, fontSize: 11, fontFamily: 'monospace',
          background: health.audioContext === 'suspended' ? 'var(--color-warning)' : 'var(--color-error)',
          color: 'var(--color-text-inverse)', pointerEvents: 'none',
        }}>
          Audio: {health.audioContext}
        </div>
      )}
      {/* Headless state sync — runs in ALL view modes (DOM, Vinyl, 3D) */}
      <DeckStateSyncBridge deckId="A" />
      <DeckStateSyncBridge deckId="B" />
      {thirdDeckActive && <DeckStateSyncBridge deckId="C" />}

      {/* ================================================================== */}
      {/* TOP BAR                                                            */}
      {/* ================================================================== */}
      {upright && (
        <div data-upright-dj-bar className="safe-area-top relative z-50 flex shrink-0 gap-1 border-b border-dark-border bg-dark-bgSecondary p-1">
          {([['Crate', showCrate, () => { setShowMore(false); setShowPlaylistModal(false); setShowCrate(!showCrate); }],
            ['Playlist', showPlaylistModal, () => { setShowMore(false); setShowCrate(false); setShowPlaylistModal(!showPlaylistModal); }],
            [autoDJEnabled ? 'Auto DJ On' : 'Auto DJ', showAutoDJ || autoDJEnabled, () => { setShowMore(false); setShowAutoDJ(true); }]] as const).map(([label, on, run]) => (
            <Button key={label} variant={on ? 'primary' : 'default'} size="sm" className="h-11 min-w-0 flex-1 !px-1 text-[11px]" aria-pressed={on} onClick={run}>{label}</Button>
          ))}
          <Button variant="default" size="sm" className={`h-11 w-11 shrink-0 !p-0 ${showMore ? '!bg-dark-bgActive' : ''}`} aria-label="More" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
            <MoreHorizontal size={18} />
          </Button>
        </div>
      )}
      {isPhone && showMore && <div data-box-backdrop className="absolute inset-0 z-40" onPointerDown={() => setShowMore(false)} />}
      <div ref={topBarRef} data-dj-top-bar className={isPhone
        ? `${showMore ? '' : 'hidden'} absolute left-1/2 ${upright ? 'top-14' : 'top-12'} z-50 max-h-[calc(100%-56px)] w-[600px] max-w-[96%] -translate-x-1/2 overflow-y-auto rounded border border-dark-borderLight bg-dark-bgSecondary p-1 shadow-xl [&_button:not(.toggle-switch)]:min-h-[44px] [&_button:not(.toggle-switch)]:min-w-[44px]`
        : `relative shrink-0 border-b border-dark-border ${calm ? 'bg-dark-bg' : 'bg-dark-bgSecondary'}`}>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-2 py-0.5 [&>*]:shrink-0">
          <>
            {more.wrap(<>
            <DJControllerSelector />
            <DJFxQuickPresets />
            </>)}
            <CalmGroup label="Decks">
            {isPhone && <Button variant="ghost" size="md" onClick={() => { setShowMore(false); setShowMixer(true); }}>Full mixer</Button>}
            {upright && loudnessEntry?.onPress && <Button variant="ghost" size="md" onClick={() => { setShowMore(false); loudnessEntry.onPress?.(); }}>Loudness meter</Button>}
            {!isPhone && <CustomSelect
              value={deckViewMode}
              onChange={(v) => useDJStore.getState().setDeckViewMode(v as 'visualizer' | 'vinyl' | '3d')}
              options={[
                { value: 'visualizer', label: 'Deck: Visualizer' },
                { value: 'vinyl', label: 'Deck: Vinyl' },
                { value: '3d', label: 'Deck: 3D' },
              ]}
              title="Select deck view mode"
            />}
            {more.wrap(
            <Button
              variant="ghost"
              size="md"
              className={thirdDeckActive ? 'btn-on' : ''}
              onClick={() => setThirdDeckActive(!thirdDeckActive)}
              title="Toggle 3rd deck (Deck C)"
            >
              Deck C
            </Button>)}
            {!upright && <Button
              ref={autoDJBtnRef}
              variant="ghost"
              size="md"
              className={showAutoDJ || autoDJEnabled ? 'btn-on' : ''}
              onClick={() => setShowAutoDJ(!showAutoDJ)}
              title="Auto DJ — automatic beatmixed playlist playback"
            >
              Auto DJ{autoDJEnabled ? ' On' : ''}
            </Button>}
            {autoDJEnabled && <DJAutoMixNowButton />}
            </CalmGroup>
            {more.wrap(<>
            <AutoDubPanel busEnabled={dubBusEnabledDJ} />
            <DJVocoderControl />
            <DJRemoteControlButton />
            </>)}
            <CalmGroup label="Music">
            {!isPhone && <Button
              variant="ghost"
              size="md"
              className={showCrate ? 'btn-on' : ''}
              onClick={() => setShowCrate(!showCrate)}
            >
              Crate
            </Button>}
            {!upright && <Button
              variant="ghost"
              size="md"
              className="max-w-[280px]"
              onClick={() => { setShowMore(false); setShowPlaylistModal(true); }}
              title={activePlaylistName ? `Active playlist: ${activePlaylistName}` : 'Open playlist manager'}
            >
              <span className="shrink-0">Playlist</span>
              {activePlaylistName && (
                <>
                  <span className="text-text-muted shrink-0">·</span>
                  <span className="truncate">{activePlaylistName}</span>
                </>
              )}
            </Button>}
            </CalmGroup>
            {/* View switch and Settings are in the fixed top bar; Panels and DJ Sets stay here. */}
            {more.wrap(<>
            <DropdownButton items={djPanelsMenuItems} zIndex={200} dataUi="button"
              className="inline-flex items-center justify-center gap-1.5 font-normal transition-colors focus:outline-none btn-ghost btn-md">
              <PanelsTopLeft size={14} />
              Panels
            </DropdownButton>
            <DJSetBrowser />
            </>)}
            {more.button}
          </>
        </div>
        <AnchoredPopover
          open={showAutoDJ && !autoDjMoved && !upright}
          onClose={() => { setShowAutoDJ(false); setShowCrate(false); }}
          anchorRef={autoDJBtnRef}
          className="w-80"
        >
          {/* The panel mounts once below and is placed into this slot, so moving it never remounts it. */}
          <DockSlot slot="home:dj-auto-dj" />
        </AnchoredPopover>
        {showAutoDJ && !upright && autoDjPanel}
      </div>
      {/* Upright the Auto DJ button is in the row of four: its panel is a sheet as high as its content. */}
      <BottomSheet isOpen={upright && showAutoDJ} onClose={closeAutoDj} title="Auto DJ" fitContent>
        <DJAutoDJPanel onClose={closeAutoDj} />
      </BottomSheet>

      {/* ================================================================== */}
      {/* CRATE PANEL (tabbed: Browser / Playlists / Online / Serato)      */}
      {/* ================================================================== */}
      {showCrate && (
        // Moved away from home the overlay wrappers turn into `contents`, so the tree (and the panel's state) stays.
        <div
          className={crateMoved ? 'contents' : 'absolute inset-x-0 bottom-0 z-[99990] px-2 pt-2'}
          style={crateMoved ? undefined : { top: upright ? 53 : topBarRef.current?.offsetHeight ?? 48 }}
          onClick={(e) => { if (!crateMoved && e.target === e.currentTarget) setShowCrate(false); }}
        >
          <div className={crateMoved ? 'contents' : isPhone ? 'h-full' : 'max-h-[50vh]'}>
            <ResponsivePanel id="dj-crate" title="Crate" phone="keep" onClose={() => setShowCrate(false)}>
              <DJCratePanel
                onClose={() => setShowCrate(false)}
                onLoadSeratoTrack={handleSeratoTrackLoad}
                tall={upright}
              />
            </ResponsivePanel>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* PLAYLIST MANAGER (modal — accessible from header)                 */}
      {/* ================================================================== */}
      {isPhone ? (
        // On a phone the manager is a page of the DJ view, under its bar, like the crate: the bar and the
        // bottom navigation stay, and a second tap on Playlist closes it.
        showPlaylistModal && (
          <PlaylistPageFrame>
            <DJPlaylistModal isOpen page onClose={() => setShowPlaylistModal(false)} />
          </PlaylistPageFrame>
        )
      ) : (
        <DJPlaylistModal isOpen={showPlaylistModal} onClose={() => setShowPlaylistModal(false)} />
      )}

      {/* ================================================================== */}
      {/* AUTO DJ PANEL                                                     */}
      {/* ================================================================== */}
      {/* Auto DJ panel is now a dropdown under the button */}

      {/* ================================================================== */}
      {/* FULL-WIDTH WAVEFORMS — Serato-style stacked at top               */}
      {/* ================================================================== */}
      <DockZone zone="top" />
      {!isPhone && <ResponsivePanel id="dj-waveforms" title="Waveforms" phone="keep">
      <div className={`flex flex-col w-full shrink-0 border-b relative transition-shadow duration-300 ${
        syncDriftMs !== null && syncDriftMs < 30
          ? 'border-accent-primary/50 shadow-glow-sm'
          : syncDriftMs !== null && syncDriftMs > 80
            ? 'border-accent-primary/30 shadow-glow-sm'
            : 'border-dark-border'
      }`}>
        <DeckAudioWaveform deckId="A" />
        <DeckAudioWaveform deckId="B" />
        {thirdDeckActive && <DeckAudioWaveform deckId="C" />}
        {/* Sync status badge between the two waveforms */}
        {syncDriftMs !== null && (
          <div className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded text-[10px] font-mono font-bold pointer-events-none z-10 ${
            syncDriftMs < 30
              ? 'bg-accent-primary text-text-inverse'
              : syncDriftMs < 80
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgActive text-text-primary'
          }`} style={{ top: layout.waveformHeight }}>
            {syncDriftMs < 30 ? 'SYNCED' : `${syncDriftMs}ms`}
          </div>
        )}
      </div>
      </ResponsivePanel>}

      {layout.regionTabs && !isPhone && deckViewMode !== '3d' && (
        <div className="px-2 pt-2 flex-shrink-0" data-dj-region-tabs>
          <TabStrip
            tabs={thirdDeckActive ? REGION_TABS : REGION_TABS.filter((t) => t.id !== 'C')}
            active={shownRegion}
            onChange={setRegionTab}
            ariaLabel="DJ deck or mixer"
            tabHeight={layout.tabStrip}
          />
        </div>
      )}

      {/* ================================================================== */}
      {/* MAIN LAYOUT: Deck A | Mixer | Deck B [| Deck C]                   */}
      {/* ================================================================== */}
      <div
        data-dj-grid
        data-dock-center
        data-dj-scale={layout.scale}
        data-dj-steps={layout.steps.join(' ')}
        data-dj-input={JSON.stringify(layout.input)}
        data-dj-floor={layout.floor.scroll ? 'true' : 'false'}
        className={`relative flex-1 grid ${isPhone ? 'gap-1' : `gap-2 ${layout.scale === 'compact' ? 'p-1' : 'p-2'}`} overflow-hidden min-h-0`}
        style={upright ? { gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'auto auto minmax(136px,1fr)' }
          : sideways ? { gridTemplateColumns: 'minmax(0,1fr) 146px minmax(0,1fr)', gridTemplateRows: 'minmax(0,1fr)' }
          : { gridTemplateColumns: layout.columns, minHeight: layout.floor.scroll ? layout.floor.minHeight : undefined }}
      >
        {upright ? (
          <>
            <div data-dj-region="deckA" className="min-h-0 min-w-0"><DJDeck deckId="A" sideways upright /></div>
            {(thirdDeckActive ? ['B', 'C'] as const : ['B'] as const).map((id) => (
              <div key={id} data-dj-region={`deck${id}`} className={`min-h-0 min-w-0 ${id === rightDeck ? '' : 'hidden'}`}>
                <DJDeck deckId={id} sideways upright onSwapDeck={thirdDeckActive ? () => setRightDeckC(!rightDeckC) : undefined} />
              </div>
            ))}
            <div data-dj-region="mixer" className="min-h-0 min-w-0"><UprightDeckMixer rightDeck={rightDeck} driftMs={syncDriftMs} /></div>
          </>
        ) : sideways ? (
          <>
            <div data-dj-region="deckA" className="min-h-0 min-w-0"><DJDeck deckId="A" sideways /></div>
            <div data-dj-region="mixer" className="min-h-0 min-w-0">
              <SidewaysMixer rightDeck={rightDeck} driftMs={syncDriftMs} crateOpen={showCrate} moreOpen={showMore}
                onCrate={() => { setShowMore(false); setShowCrate(!showCrate); }} onMore={() => setShowMore(!showMore)} />
            </div>
            {(thirdDeckActive ? ['B', 'C'] as const : ['B'] as const).map((id) => (
              <div key={id} data-dj-region={`deck${id}`} className={`min-h-0 min-w-0 ${id === rightDeck ? '' : 'hidden'}`}>
                <DJDeck deckId={id} sideways onSwapDeck={thirdDeckActive ? () => setRightDeckC(!rightDeckC) : undefined} />
              </div>
            ))}
          </>
        ) : deckViewMode === '3d' ? (
          /* ── 3D mode: Unified scene with decks + mixer side by side ──── */
          <div className="col-span-full min-h-0 min-w-0 overflow-hidden">
            <Suspense fallback={
              <div className="flex items-center justify-center w-full h-full text-text-muted text-sm">
                Loading 3D scene...
              </div>
            }>
              <DJ3DOverlay />
            </Suspense>
          </div>
        ) : (
          /* ── Standard 2D modes (Visualizer / Vinyl) ──────────────────── */
          <>
            {/* ---- Deck A (left) ---- */}
            <div data-dj-region="deckA" className={`min-h-0 min-w-0 overflow-hidden${regionHidden('A')}`}>
              <DJDeck deckId="A" />
            </div>

            {/* ---- Center Mixer ---- */}
            <div data-dj-region="mixer" className={`min-h-0 min-w-0 overflow-hidden${regionHidden('mixer')}`}>
              <DJMixer />
            </div>

            {/* ---- Deck B (right) ---- */}
            <div data-dj-region="deckB" className={`min-h-0 min-w-0 overflow-hidden${regionHidden('B')}`}>
              <DJDeck deckId="B" />
            </div>

            {/* ---- Deck C (far right, conditional) ---- */}
            {thirdDeckActive && (
              <div data-dj-region="deckC" className={`min-h-0 min-w-0 overflow-hidden${regionHidden('C')}`}>
                <DJDeck deckId="C" />
              </div>
            )}
          </>
        )}
      </div>
      <DockZone zone="bottom" />
      <BottomSheet isOpen={isPhone && showMixer} onClose={() => setShowMixer(false)} title="Mixer" snapPoints={[0.96]}>
        <div data-dj-full-mixer className="flex min-h-[440px] justify-center p-2" style={{ zoom: upright ? 1.4 : 1.6 }}><DJMixer /></div>
      </BottomSheet>
    </div>
    </DJLayoutContext.Provider>
  );
};
