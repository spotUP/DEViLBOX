/**
 * StatusBar - Bottom status bar showing current state
 * Shows tracker info in tracker/arrangement views, DJ info in DJ view.
 */

import React, { useEffect, useRef, useState as useReactState } from 'react';
import { useTrackerStore, useCursorStore, useTransportStore, useAudioStore, useMIDIStore, useUIStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useDJStore } from '@/stores/useDJStore';
import { useCollaborationStore } from '@/stores/useCollaborationStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { LoudnessMeterPanel } from '@/components/audio/LoudnessMeterPanel';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { WifiOff, X } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { KnobRow } from './KnobRow';
import { useKnobBank } from './useKnobBank';
import { HeightGlide } from '@components/ui/HeightGlide';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { trackerViewFits } from '@lib/formats/songCapabilities';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore } from '@stores/useGTUltraStore';

interface StatusBarProps {}

// ─── DJ Status Bar Content ────────────────────────────────────────────────────

const DJStatusContent: React.FC = () => {
  const {
    deck1Playing, deck2Playing,
    deck1BPM, deck2BPM,
    deck1Name, deck2Name,
    deck1Pos, deck1Total,
    deck2Pos, deck2Total,
    crossfader, curve,
  } = useDJStore(useShallow((s) => ({
    deck1Playing: s.decks.A.isPlaying,
    deck2Playing: s.decks.B.isPlaying,
    deck1BPM: s.decks.A.effectiveBPM || 0,
    deck2BPM: s.decks.B.effectiveBPM || 0,
    deck1Name: s.decks.A.trackName,
    deck2Name: s.decks.B.trackName,
    deck1Pos: s.decks.A.songPos,
    deck1Total: s.decks.A.totalPositions,
    deck2Pos: s.decks.B.songPos,
    deck2Total: s.decks.B.totalPositions,
    crossfader: s.crossfaderPosition,
    curve: s.crossfaderCurve,
  })));

  const sep = <div className="w-px h-3 bg-border opacity-50" />;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap sm:flex-nowrap sm:gap-4">
      {/* Deck 1 */}
      <span className="text-text-primary">
        <span className="text-accent-highlight font-semibold">D1</span>{' '}
        {deck1Playing ? (
          <span className="text-accent-success">PLAY</span>
        ) : (
          <span className="text-text-muted">STOP</span>
        )}
      </span>
      {deck1Name && (
        <span className="text-text-muted truncate max-w-[120px]" title={deck1Name}>
          {deck1Name}
        </span>
      )}
      <span className="text-text-primary tabular-nums">
        <span className="text-accent-highlight">{deck1BPM.toFixed(1)}</span> BPM
      </span>
      {deck1Total > 0 && (
        <span className="text-text-muted tabular-nums">
          Pos {deck1Pos}/{deck1Total}
        </span>
      )}

      {sep}

      {/* Crossfader */}
      <span className="text-text-primary">
        X-Fade{' '}
        <span className="text-accent-primary tabular-nums">{(crossfader * 100).toFixed(0)}%</span>
        <span className="text-text-muted ml-1">({curve})</span>
      </span>

      {sep}

      {/* Deck 2 */}
      <span className="text-text-primary">
        <span className="text-accent-error font-semibold">D2</span>{' '}
        {deck2Playing ? (
          <span className="text-accent-success">PLAY</span>
        ) : (
          <span className="text-text-muted">STOP</span>
        )}
      </span>
      {deck2Name && (
        <span className="text-text-muted truncate max-w-[120px]" title={deck2Name}>
          {deck2Name}
        </span>
      )}
      <span className="text-text-primary tabular-nums">
        <span className="text-accent-error">{deck2BPM.toFixed(1)}</span> BPM
      </span>
      {deck2Total > 0 && (
        <span className="text-text-muted tabular-nums">
          Pos {deck2Pos}/{deck2Total}
        </span>
      )}
    </div>
  );
};

// ─── Tracker Status Bar Content ───────────────────────────────────────────────

/** The views that have their own phone layout held upright, with no room for the status line. */
const PHONE_VIEWS_WITHOUT_LINE: readonly string[] = ['tracker', 'drumpad', 'dj', 'launcher'];

export const TrackerStatusContent: React.FC = () => {
  const cursor = useCursorStore((s) => s.cursor);
  const { currentOctave, insertMode, recordMode } = useEditorStore(
    useShallow((s) => ({
      currentOctave: s.currentOctave,
      insertMode: s.insertMode,
      recordMode: s.recordMode,
    }))
  );
  const { patternLength } = useTrackerStore(
    useShallow((s) => ({
      patternLength: s.patterns[s.currentPatternIndex]?.length || 64,
    }))
  );
  const { isPlaying, currentRow } = useTransportStore(
    useShallow((s) => ({ isPlaying: s.isPlaying, currentRow: s.currentRow }))
  );

  // Same render rules as TrackerView: where its pattern footer (Octave) and editor header (REC) show,
  // this line leaves those two out so each readout appears once.
  const activeView = useUIStore((s) => s.activeView);
  const editorFullscreen = useUIStore((s) => s.editorFullscreen);
  const storedViewMode = useUIStore((s) => s.trackerViewMode);
  const caps = useSongCapabilities();
  const editorMode = useFormatStore((s) => s.editorMode);
  const gtViewMode = useGTUltraStore((s) => s.viewMode);
  const gtDaw = editorMode === 'goattracker' && gtViewMode === 'daw';
  const panelsShown = activeView === 'tracker' && !editorFullscreen && !gtDaw;
  const footerShown = panelsShown && (trackerViewFits(caps, storedViewMode) ? storedViewMode : 'tracker') === 'tracker';

  const displayRow = isPlaying ? currentRow : cursor.rowIndex;
  const rowDisplay = `${String(displayRow).padStart(2, '0')}/${String(patternLength - 1).padStart(2, '0')}`;
  const channelDisplay = `Ch ${cursor.channelIndex + 1}`;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap sm:flex-nowrap sm:gap-4">
      <span className="text-text-primary">
        Row <span className="text-accent-primary font-semibold tabular-nums">{rowDisplay}</span>
      </span>
      <div className="w-px h-3 bg-border opacity-50" />
      <span className="text-text-primary tabular-nums min-w-[3.5ch]">{channelDisplay}</span>
      <div className="w-px h-3 bg-border opacity-50" />
      <span className="text-text-primary min-w-[6ch]">{cursor.columnType}</span>
      {!footerShown && <>
      <div className="w-px h-3 bg-border opacity-50" />
      <span className="text-text-primary">
        Oct <span className="text-accent-primary font-semibold tabular-nums">{currentOctave}</span>
      </span>
      </>}
      <div className="w-px h-3 bg-border opacity-50" />
      <span className="text-text-primary min-w-[7ch]" title={insertMode ? 'Insert mode: new data shifts rows down' : 'Overwrite mode: new data replaces existing'}>
        Mode: <span className={insertMode ? 'text-accent-warning' : 'text-accent-primary'}>{insertMode ? 'INS' : 'OVR'}</span>
      </span>
      {!panelsShown && <>
      <div className="w-px h-3 bg-border opacity-50" />
      <span data-testid="status-rec" className={`px-2 py-0.5 rounded min-w-[4ch] text-center ${recordMode ? 'bg-accent-error/20 text-accent-error' : 'text-text-primary'}`}>
        {recordMode ? 'REC' : 'EDIT'}
      </span>
      </>}
    </div>
  );
};

// ─── Drum Pad Status Bar Content ─────────────────────────────────────────────

const DrumPadStatusContent: React.FC = () => {
  const currentBank = useDrumPadStore(s => s.currentBank);
  const programCount = useDrumPadStore(s => s.programs.size);
  const noteRepeatEnabled = useDrumPadStore(s => s.noteRepeatEnabled);
  const noteRepeatRate = useDrumPadStore(s => s.noteRepeatRate);

  const sep = <div className="w-px h-3 bg-border opacity-50" />;

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap sm:flex-nowrap sm:gap-4">
      <span className="text-accent-primary font-semibold">Bank {currentBank}</span>
      {sep}
      <span className="text-text-primary">{programCount} program{programCount !== 1 ? 's' : ''}</span>
      {sep}
      <span className="text-text-muted">16 pads</span>
      {noteRepeatEnabled && (
        <>
          {sep}
          <span className="text-accent-warning">Repeat: {noteRepeatRate}</span>
        </>
      )}
    </div>
  );
};

// ─── SID Hardware Badge ───────────────────────────────────────────────────────

const SIDHardwareBadge: React.FC = () => {
  // Shown for songs with a SID chip only (has('sid-filter') is true exactly then, and when unrestricted).
  const songHasSid = useSongCapabilities().has('sid-filter');
  const sidHwMode = useSettingsStore(s => s.sidHardwareMode);
  const [connected, setConnected] = useReactState(false);
  const [active, setActive] = useReactState(false);
  const lastWriteCountRef = useRef(0);

  useEffect(() => {
    if (sidHwMode === 'off') { setConnected(false); setActive(false); return; }
    let unsub: (() => void) | undefined;
    import('@lib/sid/SIDHardwareManager').then(({ getSIDHardwareManager }) => {
      const mgr = getSIDHardwareManager();
      const update = () => {
        const st = mgr.getStatus();
        setConnected(st.connected || st.heldByPlayer);
        if (st.writeCount !== lastWriteCountRef.current) {
          lastWriteCountRef.current = st.writeCount;
          setActive(true);
        } else {
          setActive(false);
        }
      };
      update();
      const iv = setInterval(update, 500);
      unsub = mgr.onStatusChange(update);
      return () => { clearInterval(iv); unsub?.(); };
    });
    return () => unsub?.();
  }, [sidHwMode]);

  if (sidHwMode === 'off' || !songHasSid) return null;

  const label = `SID ${sidHwMode === 'webusb' ? 'USB' : 'ASID'}`;
  const dotClass = connected
    ? (active ? 'bg-accent-success animate-pulse' : 'bg-accent-success')
    : 'bg-accent-error';
  const textClass = connected ? 'text-accent-success' : 'text-accent-error';

  return (
    <>
      <span className={`flex items-center gap-1.5 ${textClass}`}>
        <span className={`w-2 h-2 rounded-full ${dotClass}`} />
        <span className="font-bold text-[10px] uppercase">{label}</span>
      </span>
      <div className="w-px h-3 bg-border opacity-50" />
    </>
  );
};

// ─── Main StatusBar ───────────────────────────────────────────────────────────

/** Whether the browser's sound is running. Also in the Panels box of the phone tracker, which has no status line. */
export const AudioStateBadge: React.FC = () => {
  const running = useAudioStore((s) => s.contextState === 'running');
  return (
    <span className={`flex items-center gap-1.5 ${running ? 'text-accent-success' : 'text-text-muted'}`}>
      <span className={`w-2 h-2 rounded-full ${running ? 'bg-accent-success' : 'bg-text-muted'}`}></span>
      {running ? 'Audio Active' : 'Audio Off'}
    </span>
  );
};

export const StatusBar: React.FC<StatusBarProps> = React.memo(() => {
  const activeView = useUIStore((s) => s.activeView);
  const collabStatus = useCollaborationStore((s) => s.status);
  const collabRoomCode = useCollaborationStore((s) => s.roomCode);

  const showKnobBar = useUIStore((s) => s.bottomPanel === 'knobs');
  const bank = useKnobBank();
  const { contextKnobs, hasMK2 } = bank;
  const { isInitialized, inputDevices, selectedInputId } = useMIDIStore(useShallow((m) => (
    { isInitialized: m.isInitialized, inputDevices: m.inputDevices, selectedInputId: m.selectedInputId })));
  const hasMIDIDevice = isInitialized && inputDevices.length > 0;
  const selectedDevice = hasMIDIDevice ? (inputDevices.find(d => d.id === selectedInputId) || inputDevices[0]) : null;
  const deviceName = selectedDevice?.name || 'MIDI Controller';

  const [showLoudness, setShowLoudness] = useReactState(false);
  // A phone has no height for this row, sideways in every view and upright in the views of PHONE_VIEWS_WITHOUT_LINE:
  // its two buttons are in the Panels box of the tracker bar, and what it reads is in the view itself.
  const { isPhone, width, height } = useResponsiveSafe();
  const upright = isPhone && width <= height && PHONE_VIEWS_WITHOUT_LINE.includes(activeView);
  const sideways = (isPhone && width > height) || upright;
  // Upright the knob bank takes the place of the keys, so it is offered only when it has a knob to show.
  const knobsToShow = !hasMK2 && contextKnobs.length > 0;
  // The Pads view has the knobs under its pads.
  const knobsOffered = !upright || (knobsToShow && activeView !== 'drumpad');
  useEffect(() => {
    if (upright && showKnobBar && !knobsToShow) useUIStore.getState().setBottomPanelOpen('knobs', false);
  }, [upright, showKnobBar, knobsToShow]);
  useEffect(() => {
    if (!sideways) return;
    const { registerPanel, unregisterPanel } = useMobilePanelStore.getState();
    if (knobsOffered) registerPanel({ id: 'knob-bank', title: 'Knobs', order: 80, onPress: () => useUIStore.getState().toggleBottomPanel('knobs') });
    registerPanel({ id: 'loudness', title: 'Loudness meter', order: 90, onPress: () => setShowLoudness((v) => !v) });
    return () => { unregisterPanel('knob-bank'); unregisterPanel('loudness'); };
  }, [sideways, knobsOffered, setShowLoudness]);
  const online = useOnlineStatus();
  return (
    <div className="flex flex-col">
      {/* MIDI Knob Controls - Expanded (hidden when nothing to control). One of the bottom panels
          (useUIStore.bottomPanel): it glides up like the Mixer and the Dub Deck and gives way to them. */}
      <HeightGlide className="shrink-0">
      {activeView !== 'vj' && activeView !== 'dj' && !(upright && activeView === 'drumpad') && !hasMK2 && showKnobBar && contextKnobs.length > 0 && (
        <KnobRow bank={bank} closeRow={upright} />
      )}
      </HeightGlide>

      {showLoudness && !upright && (
        <div className="fixed bottom-10 right-3 z-50">
          <LoudnessMeterPanel />
        </div>
      )}
      {/* Upright phone: above the tab bar, with its own way out (the button that opened it is in the Panels box). */}
      {showLoudness && upright && (
        <div data-phone-loudness className="fixed right-2 z-50 bottom-[calc(var(--mobile-tab-bar-height)+env(safe-area-inset-bottom,0px)+8px)]">
          <LoudnessMeterPanel />
          <Button variant="default" size="sm" className="absolute right-1 top-1 h-11 w-11 !p-0" aria-label="Close the loudness meter" onClick={() => setShowLoudness(false)}>
            <X size={16} />
          </Button>
        </div>
      )}

      {/* Main Status Bar */}
      {/* Under 640 px the two groups wrap: the row was wider than a phone, and the app column
          (overflow-y hidden, so overflow-x computes to auto) drew a scroll bar under it. */}
      <div data-status-bar className={`${sideways ? 'hidden' : 'flex'} relative bg-dark-bgSecondary border-t border-dark-border flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2 py-1 sm:flex-nowrap sm:px-4 sm:py-1.5 text-xs font-mono`}>
        {/* Left: View-specific content */}
        {activeView === 'dj' ? <DJStatusContent />
          : activeView === 'vj' ? (
            <div className="flex items-center gap-3 text-text-muted">
              <span className="text-accent">VJ</span>
              <span className="text-[10px]">Esc: back | Milkdrop | ISF | 3D</span>
            </div>
          )
          : activeView === 'drumpad' ? <DrumPadStatusContent />
          : <TrackerStatusContent />}

        {/* Right: MIDI Device, Audio State & Tips */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 whitespace-nowrap sm:flex-nowrap sm:gap-4">
          {/* Knob Bar Toggle — only show when there are knobs to control */}
          {activeView !== 'vj' && activeView !== 'dj' && (contextKnobs.length > 0 || hasMIDIDevice) && (
            <>
              <button
                onClick={() => useUIStore.getState().toggleBottomPanel('knobs')}
                aria-pressed={showKnobBar}
                className="flex items-center gap-1.5 text-[10px] text-text-muted hover:text-accent-primary transition-colors"
                title={showKnobBar ? "Hide knob bank" : "Show knob bank"}
              >
                {hasMIDIDevice && <span className="w-2 h-2 rounded-full bg-accent-success animate-pulse-brief"></span>}
                <span data-knob-device className="sm:font-bold sm:uppercase">{hasMIDIDevice ? deviceName : 'Knobs'}</span>
                {showKnobBar ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
              </button>
              <div className="w-px h-3 bg-border opacity-50"></div>
            </>
          )}


          {/* Global offline indicator — online-only features degrade */}
          {!online && (
            <>
              <span className="flex items-center gap-1.5 text-accent-warning" title="Offline — editing, playback and export work; Modland/HVSC browsing, CSDb, YouTube and collab need a connection">
                <WifiOff size={11} />
                <span className="font-bold uppercase text-[10px]">Offline</span>
              </span>
              <div className="w-px h-3 bg-border opacity-50"></div>
            </>
          )}

          {/* Loudness meter toggle (EBU R128) — measures only while open */}
          <button
            onClick={() => setShowLoudness(v => !v)}
            className={`flex items-center gap-1.5 text-[10px] transition-colors ${showLoudness ? 'text-accent-primary' : 'text-text-muted hover:text-accent-primary'}`}
            title={showLoudness ? 'Hide loudness meter' : 'Show loudness meter (EBU R128)'}
          >
            <span className="font-bold uppercase">LUFS</span>
          </button>
          <div className="w-px h-3 bg-border opacity-50"></div>

          {/* Collab connected badge */}
          {collabStatus === 'connected' && collabRoomCode && (
            <>
              <span className="flex items-center gap-1.5 text-accent-success">
                <span className="w-2 h-2 rounded-full bg-accent-success animate-pulse-brief" />
                <span className="font-bold">Collab</span>
                <span className="font-mono text-[10px] text-text-muted">{collabRoomCode}</span>
              </span>
              <div className="w-px h-3 bg-border opacity-50" />
            </>
          )}

          {/* SID hardware badge */}
          <SIDHardwareBadge />

          <AudioStateBadge />
        </div>
      </div>
    </div>
  );
});
