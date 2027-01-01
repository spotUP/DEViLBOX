/**
 * TrackerView - Main tracker container with pattern editor and controls
 */

import type { ComponentType } from 'react';
import { editorOfMode, hasOwnGridEditor } from '@lib/formats/songCapabilities';
import React, { useState, useEffect, useCallback } from 'react';
import { PatternEditorCanvas } from './PatternEditorCanvas';
import { SplitPatternPanes } from './SplitPatternPanes';
import { useSplitPatternStore, type PaneIndex } from '@stores/useSplitPatternStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { GridSequencer } from '@components/grid/GridSequencer';
import { PianoRollView } from './PianoRollView';
import { neoGeoChannelEffects } from '@/lib/export/neogeo/neoGeoChannelEffects';
import { proTracker4SubEffects } from '@/lib/song/protracker4EffectDescription';
import { useTrackerStore, useCursorStore, useInstrumentStore, useUIStore, useFormatStore, useTransportStore } from '@stores';
import { useShallow } from 'zustand/react/shallow';
import { useTrackerView } from '@hooks/views/useTrackerView';
import { useModuleImport } from '@hooks/tracker/useModuleImport';
import { SongLoadPanel } from './SongLoadPanel';
import { SongPositionTable } from '@/components/shared/SongPositionTable';
import { ImportDialogHost } from '@components/dialogs/ImportDialogHost';
import { InterpolateDialog } from '@components/dialogs/InterpolateDialog';
import { ValueOpsDialog, type ValueOpKind } from '@components/dialogs/ValueOpsDialog';
import { HumanizeDialog } from '@components/dialogs/HumanizeDialog';
import { ChordProgressionDialog } from './ChordProgressionDialog';
import { FindReplaceDialog } from '@components/dialogs/FindReplaceDialog';
import { SunVoxImportDialog } from '@components/instruments/SunVoxImportDialog';
import { ScaleVolumeDialog } from './ScaleVolumeDialog';
import { FadeVolumeDialog } from './FadeVolumeDialog';
import { RemapInstrumentDialog } from './RemapInstrumentDialog';
import { PatternToolsDialog } from './PatternToolsDialog';
import type { PatternTool } from '@stores/tracker/patternTools';
import { RandomizeDialog } from '@components/dialogs/RandomizeDialog';
import { AcidPatternGeneratorDialog } from '@components/dialogs/AcidPatternGeneratorDialog';
import { PatternOrderModal } from '@components/dialogs/PatternOrderModal';
import { StrumDialog } from '@components/dialogs/StrumDialog';
import { CleanupDialog } from '@components/dialogs/CleanupDialog';
import { RenderToSampleDialog } from '@components/dialogs/RenderToSampleDialog';
import { NonEditableDialog } from '@components/dialogs/NonEditableDialog';
import { NewSongWizard } from '@components/dialogs/NewSongWizard';
import { KeyboardShortcutSheet } from './KeyboardShortcutSheet';
import { EffectPicker } from './EffectPicker';
import { NamedEffectPicker } from './NamedEffectPicker';
import { openNamedEffectPicker } from './namedEffectPickerStore';
import { UndoHistoryPanel } from './UndoHistoryPanel';
import { FT2Toolbar } from './FT2Toolbar';
import { InstrumentKnobPanel } from './InstrumentKnobPanel';
import { EditorControlsBar } from './EditorControlsBar';
import { VoiceToNotesPanel } from './VoiceToNotesPanel';
import { MobilePatternInput } from './mobile/MobilePatternInput';
import { MobileTransportBar } from './mobile/MobileTransportBar';
import { SIDEWAYS_EDIT_CHANNELS, SIDEWAYS_PLAY_CHANNELS } from '@/lib/tracker/visibleChannels';
import { SidewaysKeys } from './mobile/SidewaysKeys';
import { sidewaysPianoShown } from './mobile/sidewaysPianoShown';
import { SidewaysPlayButtons, SidewaysTrackerBar } from './mobile/SidewaysTrackerBar';
import { UprightTrackerBar } from './mobile/UprightTrackerBar';
import { trackerTouchLayout } from './mobile/trackerTouchLayout';
import { useMobileTrackerInput } from './mobile/useMobileTrackerInput';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { DockZone } from '@components/layout/dock/DockZone';
import { setPanelPoppedOut, useDockLayoutStore, usePanelMoved, usePanelPoppedOut } from '@stores/useDockLayoutStore';
import { DockSlot } from '@components/layout/dock/DockHost';
import { MobilePanelBar } from '@components/layout/responsive/MobilePanelBar';
import { useMasterEffectsEntry } from '@components/layout/responsive/useMasterEffectsEntry';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useMIDIFeedback } from '@hooks/useMIDIFeedback';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { Music2, Activity, ExternalLink, Undo2, Maximize2, Minimize2 } from 'lucide-react';
import { PopOutWindow } from '@components/ui/PopOutWindow';
import { HorizontalReveal } from '@components/ui/HorizontalReveal';
import { InstrumentList } from '@components/instruments/InstrumentList';
import { editCurrentInstrument } from '@components/instruments/editCurrentInstrument';
import { PatternLibraryDock } from './PatternLibraryPanel';
import { MixerDock } from '@components/mixer/MixerPanel';
import { MusicLineView } from '@/components/musicline/MusicLineView';
import { DJPitchSlider, PhonePitchSheet } from '@components/transport/DJPitchSlider';
import { AutomationPanel } from '@components/automation/AutomationPanel';
import { useAutomationStore } from '@stores/useAutomationStore';
import { GTUltraView } from '@components/gtultra/GTUltraView';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { HivelyView } from '@components/hively/HivelyView';
import { TFMXView } from '@components/tfmx/TFMXView';
import { KlysView } from '@components/klystrack/KlysView';
import { JamCrackerView } from '@components/jamcracker/JamCrackerView';
import { SF2View } from '@components/sidfactory2/SF2View';
import { CheeseCutterView } from '@components/cheesecut/CheeseCutterView';
import { FurnaceView } from '@components/furnace/FurnaceView';
import { Sc68Visualizer } from './Sc68Visualizer';
import { MaxTraxView } from './MaxTraxView';
import { SunTronicView } from '@components/suntronic/SunTronicView';
import { TrackScopesStrip } from './TrackScopesStrip';
import { PatternBottomBar } from './PatternBottomBar';
import { DubDeckStrip } from '@components/dub/DubDeckStrip';
import { ChopStrip } from './ChopStrip';
import { PatternOrderSidebar } from '@components/arrangement/PatternOrderSidebar';
import { PatternMatrix } from '@components/arrangement/PatternMatrix';
import { startRowPreviewPrefetch } from '@engine/rowPreview/rowPreviewPrefetch';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { Button } from '../ui/Button';
import { VerticalResizeHandle } from '../ui/VerticalResizeHandle';
import { useSidePanelResize } from '@hooks/useSidePanelResize';

interface TrackerViewProps {
  onShowExport?: () => void;
  onShowHelp?: (tab?: string) => void;
  onShowMasterFX?: () => void;
  onShowInstruments?: () => void;
  onShowImportModule?: () => void;
  onShowPatterns?: () => void;
  onShowDrumpads?: () => void;
  showMasterFX?: boolean;
  showImportModule?: boolean;
  showPatterns?: boolean;
}

/** Stable no-op: an inline arrow broke PatternEditorCanvas's React.memo on every TrackerView render. */

/** Wrapper: renders PatternEditorCanvas (visual background now lives inside the grid) */
const TrackerEditorWithBg: React.FC<{
  trackerVisualBg: boolean;
  onAcidGenerator: (channelIndex: number) => void;
  onRandomize: (channelIndex: number) => void;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  channelsInSight?: number;
  channelInBar?: boolean;
}> = ({ onAcidGenerator, onRandomize, onSwipeLeft, onSwipeRight, channelsInSight, channelInBar }) => {
  const split = useSplitPatternStore((s) => s.open);
  const grid = (pane?: PaneIndex) => (
    <PatternEditorCanvas
      pane={pane}
      onAcidGenerator={onAcidGenerator}
      onRandomize={onRandomize}
      onSwipeLeft={onSwipeLeft}
      onSwipeRight={onSwipeRight}
      channelsInSight={channelsInSight}
      channelInBar={channelInBar}
    />
  );
  if (split) return <SplitPatternPanes renderGrid={grid} />;
  return <div className="relative flex-1 min-h-0">{grid()}</div>;
};

export const TrackerView: React.FC<TrackerViewProps> = ({
  onShowExport,
  onShowHelp,
  onShowInstruments,
  onShowImportModule,
  onShowDrumpads,
  showImportModule: externalShowImportModule,
}) => {
  // The responsive state: `isWide` is
  // the named 900px threshold that gates the side instrument panel.
  // Both come from src/hooks/useBreakpoint.ts — the only threshold source.
  const responsive = useResponsiveSafe();
  const { isWide } = responsive;
  // Phone and tablet: which touch surfaces there are and where they lie (one rule, tested on its own).
  const touchLayout = trackerTouchLayout(responsive);
  const sidePanels = touchLayout.sidePanels !== 'none';
  const touch = touchLayout.touch;
  useMasterEffectsEntry(touch);

  // PERFORMANCE OPTIMIZATION: Group selectors with useShallow to reduce re-render overhead
  // Shared logic: keyboard hooks, view mode, grid channel, editor mode, ML export
  const {
    viewMode,
    setViewMode,
    gridChannelIndex,
    setGridChannelIndex,
    editorMode,
  } = useTrackerView();

  // Formats with their own editor view (registry setFormatEditor), which can be popped out and do not take the phone channel window.
  const isCustomFormatEditor = hasOwnGridEditor(editorMode);

  // Phone-only input surface: the input dock.
  // The hook runs on every screen — hooks cannot be conditional — but nothing
  // it returns is rendered unless the screen is a touch screen (phone or tablet).
  const mobileInput = useMobileTrackerInput();
  const inputDockShown = touchLayout.touch && mobileInput.inputShown;
  // Phone held sideways: tools in one row above, keys below. Both fold away while the song plays, for the pattern.
  const sideways = touchLayout.dock === 'keys';
  const [keysInPlay, setKeysInPlay] = useState(false);
  const songPlaying = useTransportStore((s) => s.isPlaying);
  const [playSeen, setPlaySeen] = useState(songPlaying);
  if (playSeen !== songPlaying) { setPlaySeen(songPlaying); setKeysInPlay(false); }
  // Phone held upright: two rows of tools above the grid, the key dock under it.
  const upright = responsive.isPhone && !sideways;
  // The knob bank takes the place of the keys there, with its own way back.
  const knobsOpen = useUIStore((s) => s.bottomPanel === 'knobs');
  const sidewaysKeys = sideways && (mobileInput.inputShown || keysInPlay);
  // Held sideways the Dub Deck takes the place of the piano keys while it is open: both together left the deck one
  // row of its moves (owner 2027-01-01). They are back when it closes; the row of edit tools stays.
  const dubOpen = useUIStore((s) => s.bottomPanel === 'dub');
  const sidewaysPiano = sidewaysPianoShown({ sidewaysKeys, dubOpen });

  // MPK Mini pad LED feedback + OLED display sync
  useMIDIFeedback();

  const {
    patterns,
    scaleVolume,
    fadeVolume,
    remapInstrument,
  } = useTrackerStore(useShallow((state) => ({
    patterns: state.patterns,
    scaleVolume: state.scaleVolume,
    fadeVolume: state.fadeVolume,
    remapInstrument: state.remapInstrument,
  })));
  // Fine-grained selector for cursor.channelIndex only — avoids re-rendering
  // the entire TrackerView on every cursor row/column move
  const cursorChannelIndex = useCursorStore((state) => state.cursor.channelIndex);

  const trackerVisualBg = useSettingsStore((s) => s.trackerVisualBg);
  const pendingSunVoxFile = useUIStore((state) => state.pendingSunVoxFile);
  const setPendingSunVoxFile = useUIStore((state) => state.setPendingSunVoxFile);
  const dialogOpen = useUIStore((state) => state.dialogOpen);
  const closeDialogCommand = useUIStore((state) => state.closeDialogCommand);
  const patternEditorPoppedOut = usePanelPoppedOut('pattern-editor');
  const editorFullscreen = useUIStore((state) => state.editorFullscreen);
  const toggleEditorFullscreen = useUIStore((state) => state.toggleEditorFullscreen);

  // Escape exits editor fullscreen mode
  useEffect(() => {
    if (!editorFullscreen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { toggleEditorFullscreen(); e.preventDefault(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [editorFullscreen, toggleEditorFullscreen]);

  // Import handlers (extracted to hook)
  const { handleSunVoxImport } = useModuleImport();

  // GT Ultra DAW mode — hook must be called before any early returns (rules of hooks)
  const gtViewMode = useGTUltraStore((s) => s.viewMode);

  // Dialog state
  const [showInterpolate, setShowInterpolate] = useState(false);
  const [showHumanize, setShowHumanize] = useState(false);
  const [showChordProgression, setShowChordProgression] = useState(false);
  const [valueOp, setValueOp] = useState<ValueOpKind | null>(null);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [showShortcutSheet, setShowShortcutSheet] = useState(false);
  const [showStrum, setShowStrum] = useState(false);
  const [voicePanelOpen, setVoicePanelOpen] = useState(false);
  const [showEffectPicker, setShowEffectPicker] = useState(false);
  const [showUndoHistory, setShowUndoHistory] = useState(false);
  const [internalShowImportModule, setInternalShowImportModule] = useState(false);
  // FT2 dialogs
  const [showScaleVolume, setShowScaleVolume] = useState(false);
  const [showFadeVolume, setShowFadeVolume] = useState(false);
  const [showRemapInstrument, setShowRemapInstrument] = useState(false);
  const [patternTool, setPatternTool] = useState<PatternTool['kind'] | null>(null);
  const [volumeOpScope, setVolumeOpScope] = useState<'block' | 'track' | 'pattern'>('block');
  const [remapOpScope, setRemapOpScope] = useState<'block' | 'track' | 'pattern' | 'song'>('block');
  // Randomize dialog
  const [showRandomize, setShowRandomize] = useState(false);
  const [randomizeChannel, setRandomizeChannel] = useState(0);
  // Acid generator dialog (channel header Fill menu)
  const [acidGeneratorChannel, setAcidGeneratorChannel] = useState<number | null>(null);
  // Pattern order modal
  const [showPatternOrder, setShowPatternOrder] = useState(false);
  const hasC64Sid = useFormatStore((state) => state.c64SidFileData !== null);
  // A traced SID import fills real patterns: show the grid then; the scope only when the trace gave no notes.
  const sidScopeOnly = hasC64Sid && !patterns.some((p) => p.channels.some((ch) => ch.rows.some((c) => c.note > 0)));
  const caps = useSongCapabilities();

  // Mobile swipe handlers for cursor navigation
  const handleSwipeLeft = useCallback(() => {
    if (!touch) return;
    useCursorStore.getState().moveCursor('left');
  }, [touch]);

  const handleSwipeRight = useCallback(() => {
    if (!touch) return;
    useCursorStore.getState().moveCursor('right');
  }, [touch]);

  // Edit instrument — AU bridge instruments open their native GUI instead of our editor
  const handleEditInstrument = useCallback(() => {
    editCurrentInstrument(onShowInstruments);
  }, [onShowInstruments]);

  // Use external or internal import state
  const showImportModule = externalShowImportModule ?? internalShowImportModule;
  const setShowImportModule = onShowImportModule ?? setInternalShowImportModule;

  // Close pattern editor pop-out when editor mode changes
  useEffect(() => {
    setPanelPoppedOut('pattern-editor', false);
  }, [editorMode]);

  // Instrument panel state (shared with GL via store)
  const showInstrumentPanel = useUIStore((s) => s.showInstrumentPanel);
  // Docked or floating elsewhere: its home resize handle has nothing to size.
  const instrumentListMoved = useDockLayoutStore((s) => !!s.layouts.tracker?.panels['instrument-list']);
  const { width: instrumentListWidth, panelRef: instrumentListPanelRef, handleProps: instrumentListHandleProps } = useSidePanelResize('instrumentList', 'Resize the instrument list', 'right');
  const setShowInstrumentPanel = useUIStore((s) => s.setShowInstrumentPanel);
  const [showCleanup, setShowCleanup] = useState(false);
  const [showRenderToSample, setShowRenderToSample] = useState(false);
  const [showAutomation, setShowAutomation] = useState(false);
  const automationMoved = usePanelMoved('tracker', 'automation-editor');

  // Merge keyboard-triggered dialog commands into local dialog state
  useEffect(() => {
    if (!dialogOpen) return;
    switch (dialogOpen) {
      case 'interpolate-volume':
      case 'interpolate-effect':
        setShowInterpolate(true);
        break;
      case 'humanize':
        setShowHumanize(true);
        break;
      case 'strum':
        setShowStrum(true);
        break;
      case 'chord-progression':
        setShowChordProgression(true);
        break;
      case 'scale-values':
        setValueOp('scale');
        break;
      case 'transpose-values':
        setValueOp('transpose');
        break;
      case 'collapse-rows':
        setValueOp('collapse');
        break;
      case 'expand-rows':
        setValueOp('expand');
        break;
      case 'randomize-values':
        setValueOp('randomize');
        break;
      case 'find-replace':
        setShowFindReplace(true);
        break;
      case 'scale-volume-block':
        setVolumeOpScope('block');
        setShowScaleVolume(true);
        break;
      case 'scale-volume-track':
        setVolumeOpScope('track');
        setShowScaleVolume(true);
        break;
      case 'scale-volume-pattern':
        setVolumeOpScope('pattern');
        setShowScaleVolume(true);
        break;
      case 'fade-volume':
      case 'fade-volume-block':
        setVolumeOpScope('block');
        setShowFadeVolume(true);
        break;
      case 'fade-volume-track':
        setVolumeOpScope('track');
        setShowFadeVolume(true);
        break;
      case 'fade-volume-pattern':
        setVolumeOpScope('pattern');
        setShowFadeVolume(true);
        break;
      case 'remap-instrument-block':
      case 'remap-instrument-track':
      case 'remap-instrument-pattern':
      case 'remap-instrument-song':
        setRemapOpScope(dialogOpen.slice('remap-instrument-'.length) as 'block' | 'track' | 'pattern' | 'song');
        setShowRemapInstrument(true);
        break;
      case 'pattern-tool-transpose':
      case 'pattern-tool-split':
      case 'pattern-tool-operands':
      case 'pattern-tool-relocate':
        setPatternTool(dialogOpen.slice('pattern-tool-'.length) as PatternTool['kind']);
        break;
      case 'song-cleanup':
        setShowCleanup(true);
        break;
      case 'render-to-sample':
        setShowRenderToSample(true);
        break;
      case 'keyboard-help':
        setShowShortcutSheet(true);
        break;
    }
    closeDialogCommand();
  }, [dialogOpen, closeDialogCommand]);

  // Sync grid channel with tracker cursor when switching views
  useEffect(() => {
    if (viewMode === 'grid') {
      requestAnimationFrame(() => {
        setGridChannelIndex(cursorChannelIndex);
      });
    }
  }, [viewMode, cursorChannelIndex]);

  // Keyboard shortcuts for dialogs
  const handleDialogShortcuts = useCallback((e: KeyboardEvent) => {
    // Ignore if typing in input
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    // Ctrl+H: Humanize
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setShowHumanize(true);
      return;
    }

    // Ctrl+F: Find & Replace
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setShowFindReplace(true);
      return;
    }

    // Ctrl+O: Open/Import Module
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      setShowImportModule(true);
      return;
    }

    // ?: Keyboard shortcut cheat sheet
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setShowShortcutSheet(prev => !prev);
      return;
    }

    // Ctrl+E: Effect picker popup
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (openNamedEffectPicker()) return; // a cell written by name has its own list
      setShowEffectPicker(prev => !prev);
      return;
    }

    // Ctrl+Shift+H: Undo history panel
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h' && e.shiftKey && !e.altKey) {
      e.preventDefault();
      setShowUndoHistory(prev => !prev);
      return;
    }

  }, [
    setShowImportModule,
    setShowHumanize,
    setShowFindReplace
  ]);

  useEffect(() => {
    window.addEventListener('keydown', handleDialogShortcuts);
    return () => window.removeEventListener('keydown', handleDialogShortcuts);
  }, [handleDialogShortcuts]);

  // NOTE: usePatternPlayback() is called in App.tsx so it persists across view switches

  // Row preview prefetch: a stopped engine-played song renders the row under the cursor ahead of an Enter.
  useEffect(() => startRowPreviewPrefetch(), []);

  // Randomize handler
  const handleRandomize = useCallback((channelIndex: number) => {
    setRandomizeChannel(channelIndex);
    setShowRandomize(true);
  }, []);
  // Stable so PatternEditorCanvas's React.memo holds.
  const handleAcidGenerator = useCallback((channelIndex: number) => setAcidGeneratorChannel(channelIndex), []);

  // One list, drawn in the desktop column or in the tablet side column.
  const instrumentList = (
    <InstrumentList variant="ft2" showPreviewOnClick={true} showEditButton={true} onEditInstrument={handleEditInstrument} />
  );

  // GT Ultra DAW mode flag
  const isGTDAWMode = editorMode === 'goattracker' && gtViewMode === 'daw';

  // Desktop view (GT Ultra DAW mode uses a simplified layout)
  return isGTDAWMode ? (
    <div className="flex-1 min-h-0 flex flex-row bg-dark-bg overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col"><GTUltraView /></div>
    </div>
  ) : (
    <div className={`flex-1 min-h-0 flex flex-col bg-dark-bg overflow-y-hidden ${touchLayout.sidePanels === 'wide' ? 'relative pr-80' : touchLayout.sidePanels === 'narrow' ? 'relative pr-60' : ''}`} data-tracker-case="true">
      {/* Phone and tablet: the combined header + transport bar, and one button per panel
          that moved into a sheet. Both render nothing on a desktop. */}
      {sidewaysKeys && (
        <SidewaysTrackerBar onNoteOff={() => mobileInput.handleNoteInput(97)} onDelete={mobileInput.handleDelete}
          onCopy={mobileInput.handleCopy} onCut={mobileInput.handleCut} onPaste={mobileInput.handlePaste} />
      )}
      {upright && <UprightTrackerBar formatLabel={isCustomFormatEditor ? editorMode : undefined} />}
      {touchLayout.touch && !responsive.isPhone && (
        <MobileTransportBar formatLabel={isCustomFormatEditor ? editorMode : undefined} />
      )}
      {!responsive.isPhone && <MobilePanelBar />}

      {/* FT2 Style Toolbar (hidden in editor fullscreen mode) */}
      {!editorFullscreen && (
        /* Sized by its content, never squeezed: the toolbar's rows WRAP at
           narrow widths (index.css mobile rules), and a shrinkable box with a
           fixed minimum kept its 80 px while the wrapped rows painted on over
           the controls beneath — "one yellow and one red on top of each other",
           with the hover tooltip coming from the numeric input underneath
           (2026-09-22). */
        <ResponsivePanel id="toolbar" title="Toolbar" phone="hide" tablet="sheet" order={10}>
          <div className="flex-shrink-0">
            <FT2Toolbar
              onShowExport={onShowExport}
              onShowHelp={onShowHelp}
            />
          </div>
        </ResponsivePanel>
      )}

      {/* Instrument Knob Panel (hidden in editor fullscreen mode) */}
      {!editorFullscreen && (
        <ResponsivePanel id="instrument-knobs" title="Instrument" phone="sheet" tablet="sheet" order={20} phoneHeight="tall">
          {/* Gives way before anything else in the column when the window is short; the panel scrolls inside. */}
          <div className="min-h-0 shrink-[999] flex flex-col">
            <InstrumentKnobPanel />
          </div>
        </ResponsivePanel>
      )}

      {/* Track Scopes Strip — per-channel mini oscilloscopes (hidden in fullscreen).
          Decoration on a phone, and it costs a render loop per channel.
          GT Ultra Studio hides it: the sound designer and table editor need the room. */}
      {!editorFullscreen && viewMode === 'tracker' && !(editorMode === 'goattracker' && gtViewMode === 'studio') && (
        <ResponsivePanel id="scopes" title="Scopes" phone="hide" tablet="hide">
          <TrackScopesStrip />
        </ResponsivePanel>
      )}

      {/* Editor Controls Toolbar (hidden in fullscreen) */}
      {!editorFullscreen && (
      <ResponsivePanel id="editor-controls" title="Editor" phone="sheet" phoneSideways="side" tablet="collapse" order={15}>
        <EditorControlsBar
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          gridChannelIndex={gridChannelIndex}
          onGridChannelChange={setGridChannelIndex}
          onShowAutomation={() => setShowAutomation(true)}
          onShowDrumpads={onShowDrumpads}
          showVoicePanel={voicePanelOpen}
          onToggleVoicePanel={() => setVoicePanelOpen(v => !v)}
        />
      </ResponsivePanel>
      )}

      {/* Dock frame: the four dock zones (plan 2026-12-15-panel-docking) around the main content row.
          Empty zones render nothing, so the default layout is the row alone. */}
      <div className="flex-1 min-h-[min(240px,33vh)] min-w-0 flex flex-col" data-dock-frame="tracker">
      <DockZone zone="top" />
      {/* Main Content Area with Pattern Editor and Instrument Panel - Flexbox Layout */}
      {/* data-order-host: the retro looks frame this row. A :has(> [data-order-list]) selector here
          cost a 70 ms style recalc of the whole view on every DOM mutation (scroll stutter). */}
      <div className="flex-1 min-h-0 min-w-0 relative z-10 flex overflow-hidden" data-order-host={!editorFullscreen && viewMode === 'tracker' ? '' : undefined}>
        <DockZone zone="left" />

        {/* Pattern Order Sidebar - Renoise-style (tracker view only, hidden in fullscreen) */}
        {!editorFullscreen && viewMode === 'tracker' && !sidePanels && (
          <ResponsivePanel id="pattern-order" title="Order" phone="sheet" phoneSideways="side" order={30}>
            <PatternOrderSidebar />
          </ResponsivePanel>
        )}

        {/* Pattern Editor / Grid Sequencer - Flex item 1 */}
        {/* Size container: the dub deck caps its height at a share of THIS
            column (cqh), not of the viewport. A viewport cap let the deck grow
            past the column on short windows, where overflow-hidden clipped it. */}
        <div className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden [container-type:size]" data-tracker-editor="true" data-dock-center="true">
          <SongLoadPanel />
          {viewMode === 'tracker' ? (
            (() => {
              // Determine if this is a custom format editor that can be popped out
              const isCustomFormat = isCustomFormatEditor;
              const formatLabel = editorOfMode(editorMode)?.label;
              const formatViews: Partial<Record<string, ComponentType>> = {
                goattracker: GTUltraView, hively: HivelyView, klystrack: KlysView, jamcracker: JamCrackerView,
                sidfactory2: SF2View, cheesecutter: CheeseCutterView, furnace: FurnaceView, tfmx: TFMXView,
                maxtrax: MaxTraxView, suntronic: SunTronicView, sc68: Sc68Visualizer, musicline: MusicLineView,
              };
              const FormatView = formatViews[editorMode];

              // Build the editor content
              const editorContent = FormatView ? (
                <FormatView />
              ) : (
                sidScopeOnly ? (
                  <Sc68Visualizer />
                ) : (
                  <div className="flex flex-1 min-h-0 min-w-0">
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                  <SongPositionTable />
                  <TrackerEditorWithBg
                    trackerVisualBg={trackerVisualBg}
                    onAcidGenerator={handleAcidGenerator}
                    onRandomize={handleRandomize}
                    onSwipeLeft={handleSwipeLeft}
                    onSwipeRight={handleSwipeRight}
                    channelsInSight={sideways ? (sidewaysKeys ? SIDEWAYS_EDIT_CHANNELS : SIDEWAYS_PLAY_CHANNELS) : undefined}
                    channelInBar={upright}
                  />
                  </div>
                  <VoiceToNotesPanel isOpen={voicePanelOpen} onClose={() => setVoicePanelOpen(false)} />
                  </div>
                )
              );

              // Custom format: support pop-out
              if (isCustomFormat && patternEditorPoppedOut) {
                return (
                  <>
                    <PopOutWindow
                      isOpen={true}
                      onClose={() => setPanelPoppedOut('pattern-editor', false)}
                      title={`DEViLBOX — ${formatLabel || editorMode} Editor`}
                      width={1100}
                      height={700}
                    >
                      <div className="flex flex-col h-screen w-screen bg-dark-bg">
                        <div className="flex items-center gap-2 px-3 py-1 bg-dark-bgSecondary border-b border-dark-border shrink-0">
                          <span className="text-xs font-bold text-accent-primary">{formatLabel}</span>
                          <span className="text-xs text-ft2-textDim">Pattern Editor — Popped Out</span>
                          <div className="flex-1" />
                          <Button variant="default" size="sm"
                            className="flex items-center gap-1 px-2 py-0.5 text-xs bg-dark-bg hover:bg-dark-bgTertiary text-text-muted hover:text-text-primary rounded border border-dark-border transition-colors"
                            onClick={() => setPanelPoppedOut('pattern-editor', false)}
                            title="Restore to main window"
                          >
                            <Undo2 size={12} />
                            Restore
                          </Button>
                        </div>
                        <div className="flex-1 min-h-0">
                          {editorContent}
                        </div>
                      </div>
                    </PopOutWindow>

                    {/* Placeholder in main window */}
                    <div className="flex-1 flex items-center justify-center bg-dark-bg">
                      <div className="text-center">
                        <ExternalLink size={32} className="mx-auto mb-2 text-accent-primary opacity-50" />
                        <p className="text-sm text-ft2-textDim">{formatLabel} Editor — Popped Out</p>
                        <Button variant="default" size="sm"
                          className="mt-2 px-3 py-1 text-xs bg-dark-bgSecondary hover:bg-dark-bgTertiary text-text-primary rounded border border-dark-border transition-colors"
                          onClick={() => setPanelPoppedOut('pattern-editor', false)}
                        >
                          Restore
                        </Button>
                      </div>
                    </div>
                  </>
                );
              }

              // Custom format: show with pop-out button overlay
              if (isCustomFormat) {
                return (
                  <div className="relative flex-1 min-h-0 flex flex-col">
                    {editorContent}
                    <div className="absolute bottom-1 right-1 z-20 flex gap-1">
                      <Button variant="default" size="sm"
                        className="p-1 rounded bg-dark-bg/80 hover:bg-dark-bgTertiary text-text-muted hover:text-accent-primary border border-dark-border/50 transition-colors [@media(pointer:coarse)]:min-w-[44px] [@media(pointer:coarse)]:min-h-[44px]"
                        onClick={toggleEditorFullscreen}
                        title={editorFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen editor'}
                      >
                        {editorFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </Button>
                      {!editorFullscreen && (
                        <Button variant="default" size="sm"
                          className="p-1 rounded bg-dark-bg/80 hover:bg-dark-bgTertiary text-text-muted hover:text-accent-primary border border-dark-border/50 transition-colors"
                          onClick={() => setPanelPoppedOut('pattern-editor', true, { w: 1200, h: 800 })}
                          title="Pop out editor to separate window"
                        >
                          <ExternalLink size={14} />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              }

              // Standard format (PatternEditorCanvas) — with fullscreen button
              return (
                <div className="relative flex-1 min-h-0 flex flex-col">
                  {editorContent}
                  {sideways && !sidewaysKeys && <SidewaysPlayButtons onShowKeys={() => setKeysInPlay(true)} />}
                  <div className={`absolute bottom-1 right-1 z-20 ${responsive.isPhone ? 'hidden' : ''}`}>
                    <Button variant="default" size="sm"
                      className="p-1 rounded bg-dark-bg/80 hover:bg-dark-bgTertiary text-text-muted hover:text-accent-primary border border-dark-border/50 transition-colors [@media(pointer:coarse)]:min-w-[44px] [@media(pointer:coarse)]:min-h-[44px]"
                      onClick={toggleEditorFullscreen}
                      title={editorFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen editor'}
                    >
                      {editorFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </Button>
                  </div>
                </div>
              );
            })()
          ) : viewMode === 'matrix' ? (
            <PatternMatrix />
          ) : viewMode === 'grid' ? (
            <GridSequencer channelIndex={gridChannelIndex} />
          ) : viewMode === 'pianoroll' ? (
            <PianoRollView channelIndex={gridChannelIndex} />
          ) : null}

          {/* Pattern Bottom Bar — edit step, octave, column toggles (tracker view only) */}
          {!editorFullscreen && viewMode === 'tracker' && (
            <ResponsivePanel id="pattern-options" title="Options" phone="sheet" phoneSideways="side" tablet="sheet" order={40}>
              <PatternBottomBar />
            </ResponsivePanel>
          )}

          {/* Chop strip: live generator controls for a generated chop pattern; renders nothing elsewhere. */}
          {viewMode === 'tracker' && (
            <ResponsivePanel id="chop" title="Chop" phone="hide">
              <ChopStrip />
            </ResponsivePanel>
          )}

          {/* The bottom panels: Dub Deck and Mixer, one open at a time in this one place
              (useUIStore.bottomPanel; their buttons sit side by side in EditorControlsBar,
              the knob bank is the third and lives in StatusBar for every view).
              The Dub Deck strip is rendered in both normal and editor-fullscreen modes
              and stays mounted while closed: it owns the dub bus wiring. */}
          {viewMode === 'tracker' && (
            /* `keep`, not `sheet`: the strip owns the dub bus toggle, and a sheet
               unmounts its content when it closes. Closed, it draws nothing; on a
               phone its button is in MobilePanelBar (DubDeckStrip). */
            <ResponsivePanel id="dub-deck" title="Dub Deck" phone="keep">
              <DubDeckStrip />
            </ResponsivePanel>
          )}
          {!editorFullscreen && viewMode === 'tracker' && <MixerDock />}

        </div>

        {/* DJ Pitch Slider - Flex item 3 (hidden in fullscreen) */}
        {!editorFullscreen && (
          <ResponsivePanel id="pitch" title="Pitch" phone="sheet" phoneSideways="side" tablet="sheet" order={60}>
            {responsive.isPhone ? <PhonePitchSheet /> : (
            <div className="flex-shrink-0 self-stretch border-l border-ft2-border bg-ft2-header">
              <DJPitchSlider className="h-full" />
            </div>
            )}
          </ResponsivePanel>
        )}

        {/* Pattern library (GF-5): 340 px beside the editor, a sheet on a phone */}
        {!editorFullscreen && <PatternLibraryDock />}

        {/* Instrument Panel Toggle Button - Flex item 3 */}
        {isWide && !sidePanels && (
          <Button variant="default" size="sm"
            onClick={() => setShowInstrumentPanel(!showInstrumentPanel)}
            className={`
              flex-shrink-0 w-6 flex items-center justify-center
              bg-ft2-header border-l border-ft2-border
              hover:bg-ft2-border transition-colors
              ${showInstrumentPanel ? 'text-ft2-highlight' : 'text-ft2-textDim'}
            `}
            title={showInstrumentPanel ? 'Hide Instruments' : 'Show Instruments'}
          >
            <Music2 size={14} className={showInstrumentPanel ? '' : 'rotate-180'} />
          </Button>
        )}

        {/* Instrument List Panel - Flex item 3 - Collapsed in fullscreen */}
        {isWide && !sidePanels && showInstrumentPanel && !instrumentListMoved && <VerticalResizeHandle {...instrumentListHandleProps} />}
        {isWide && !sidePanels && (
          <ResponsivePanel id="instrument-list" title="Instruments" phone="hide">
          <HorizontalReveal open={showInstrumentPanel} className="flex-shrink-0">
            <div ref={instrumentListPanelRef} style={{ maxWidth: instrumentListWidth }}
              className={`flex-shrink-0 flex flex-col overflow-hidden ${
              // The container query that hides the badges is scoped to the
              // fullscreen panel ONLY, because that is the one with a fixed
              // width. The normal panel is w-fit: its width follows its content,
              // so making it a query container would be circular — hiding the
              // badges would shrink the content, which shrinks the panel, which
              // keeps them hidden for good.
              // A dragged width is the most the panel may take, never empty space beside the columns.
              editorFullscreen ? 'instrument-panel w-56' : instrumentListWidth !== undefined ? 'w-fit' : 'w-fit min-w-[12rem]'}`}>
              {instrumentList}
            </div>
          </HorizontalReveal>
          </ResponsivePanel>
        )}
        <DockZone zone="right" />
      </div>
      <DockZone zone="bottom" />
      </div>

      {/* Phone and tablet: the input dock (Notes, Values, Edit). It leaves during playback unless record mode is
          on. A desktop has a keyboard, so this is additive, not a fork. */}
      {sidewaysPiano && <SidewaysKeys onNoteInput={mobileInput.handleNoteInput} onHexInput={mobileInput.handleHexInput} />}
      {inputDockShown && !sideways && !(upright && knobsOpen) && (
        <MobilePatternInput
          onNoteInput={mobileInput.handleNoteInput}
          onHexInput={mobileInput.handleHexInput}
          onDelete={mobileInput.handleDelete}
          onCopy={mobileInput.handleCopy}
          onCut={mobileInput.handleCut}
          onPaste={mobileInput.handlePaste}
        />
      )}

      {/* Tablet: Order list and Instruments as a side column at full height, rows at finger size.
          The lists are the desktop components; only their row height and the order list's width change. */}
      {sidePanels && (
        <aside data-tablet-side-panels={touchLayout.sidePanels}
          className={`absolute top-0 right-0 bottom-0 ${touchLayout.sidePanels === 'wide' ? 'w-80' : 'w-60'} flex flex-col border-l border-dark-border bg-dark-bgSecondary [&_button]:min-h-[44px] [&_.instrument-list-item]:min-h-[44px] [&_[data-order-list]]:!w-full`}>
          <section aria-label="Order list" className="h-2/5 min-h-0 flex flex-col border-b border-dark-border">
            <h2 className="shrink-0 px-3 py-2 text-[11px] font-normal text-text-secondary">Order list</h2>
            <div className="flex-1 min-h-0"><PatternOrderSidebar /></div>
          </section>
          <section aria-label="Instruments" className="flex-1 min-h-0 flex flex-col">
            <h2 className="shrink-0 px-3 py-2 text-[11px] font-normal text-text-secondary">Instruments</h2>
            <div className="flex-1 min-h-0 overflow-hidden">{instrumentList}</div>
          </section>
        </aside>
      )}

      {/* Dialogs */}
      <InterpolateDialog isOpen={showInterpolate} onClose={() => setShowInterpolate(false)} />
      <ValueOpsDialog isOpen={valueOp !== null} onClose={() => setValueOp(null)} initialOp={valueOp ?? 'scale'} />
      <HumanizeDialog isOpen={showHumanize} onClose={() => setShowHumanize(false)} />
      {showChordProgression && <ChordProgressionDialog onClose={() => setShowChordProgression(false)} />}
      <FindReplaceDialog isOpen={showFindReplace} onClose={() => setShowFindReplace(false)} />
      <KeyboardShortcutSheet isOpen={showShortcutSheet} onClose={() => setShowShortcutSheet(false)} />
      <StrumDialog isOpen={showStrum} onClose={() => setShowStrum(false)} />
      <NonEditableDialog />
      <NewSongWizard />
      <NamedEffectPicker />
      <EffectPicker
        isOpen={showEffectPicker}
        onSelect={(effTyp, eff) => {
          const { setCell } = useTrackerStore.getState();
          const { cursor } = useCursorStore.getState();
          setCell(cursor.channelIndex, cursor.rowIndex, { effTyp, eff });
          setShowEffectPicker(false);
        }}
        onClose={() => setShowEffectPicker(false)}
        synthType={(() => {
          // Get synth type from current cell's instrument
          const { cursor } = useCursorStore.getState();
          const { patterns, currentPatternIndex } = useTrackerStore.getState();
          const pattern = patterns[currentPatternIndex];
          if (!pattern) return undefined;
          const cell = pattern.channels[cursor.channelIndex]?.rows[cursor.rowIndex];
          if (!cell?.instrument) return undefined;
          const inst = useInstrumentStore.getState().getInstrument(cell.instrument);
          return inst?.synthType;
        })()}
        allowedEffects={neoGeoChannelEffects(useFormatStore.getState().furnaceNative?.chipIds, useCursorStore.getState().cursor.channelIndex)}
        effectFits={caps.effectFits}
        subEffects={proTracker4SubEffects(useFormatStore.getState().uadePatternLayout)}
      />
      <ResponsivePanel id="undo-history" title="Undo History" phone="keep" onClose={() => setShowUndoHistory(false)}>
        <UndoHistoryPanel isOpen={showUndoHistory} onClose={() => setShowUndoHistory(false)} />
      </ResponsivePanel>
      <ImportDialogHost open={showImportModule} onClose={() => setShowImportModule(false)} />

      {/* SunVox patch/song import dialog */}
      {pendingSunVoxFile && (
        <SunVoxImportDialog
          onClose={() => setPendingSunVoxFile(null)}
          onImport={handleSunVoxImport}
          initialFile={pendingSunVoxFile}
        />
      )}

      {/* FT2 Dialogs */}
      {showScaleVolume && (
        <ScaleVolumeDialog
          scope={volumeOpScope}
          onConfirm={(factor) => {
            scaleVolume(volumeOpScope, factor);
            setShowScaleVolume(false);
          }}
          onCancel={() => setShowScaleVolume(false)}
        />
      )}
      {showFadeVolume && (
        <FadeVolumeDialog
          scope={volumeOpScope}
          onConfirm={(startVol, endVol) => {
            fadeVolume(volumeOpScope, startVol, endVol);
            setShowFadeVolume(false);
          }}
          onCancel={() => setShowFadeVolume(false)}
        />
      )}
      {showRemapInstrument && (
        <RemapInstrumentDialog
          scope={remapOpScope}
          onConfirm={(source, dest) => {
            remapInstrument(source, dest, remapOpScope);
            setShowRemapInstrument(false);
          }}
          onCancel={() => setShowRemapInstrument(false)}
        />
      )}
      {patternTool && <PatternToolsDialog kind={patternTool} onClose={() => setPatternTool(null)} />}
      {showPatternOrder && (
        <PatternOrderModal onClose={() => setShowPatternOrder(false)} />
      )}
      <CleanupDialog isOpen={showCleanup} onClose={() => setShowCleanup(false)} />
      {showRenderToSample && <RenderToSampleDialog onClose={() => setShowRenderToSample(false)} />}
      {showRandomize && (
        <RandomizeDialog
          channelIndex={randomizeChannel}
          onClose={() => setShowRandomize(false)}
        />
      )}
      {acidGeneratorChannel !== null && (
        <AcidPatternGeneratorDialog
          channelIndex={acidGeneratorChannel}
          onClose={() => setAcidGeneratorChannel(null)}
        />
      )}
      {/* Mounts once here; at home DockedPanel places it into the modal's slot, so moving it never remounts it. */}
      {showAutomation && (
        <ResponsivePanel id="automation-editor" title="Automation Editor" phone="keep" homeSlot="home:automation-editor" onClose={() => setShowAutomation(false)}>
          <div className="flex-1 min-h-0 h-full overflow-y-auto scrollbar-modern">
            <AutomationPanel />
          </div>
        </ResponsivePanel>
      )}
      <Modal
        isOpen={showAutomation && !automationMoved}
        onClose={() => setShowAutomation(false)}
        closeOnEnter={false}
        closeOnBackdropClick={false}
        size="2xl"
        className="flex flex-col"
      >
            <ModalHeader
              title="Automation Editor"
              icon={<Activity size={20} className="text-accent-primary" />}
              onClose={() => setShowAutomation(false)}
            />
            <DockSlot slot="home:automation-editor" className="flex-1 min-h-0 flex flex-col" />
            {/* Footer — Cancel / OK */}
            <div className="flex items-center justify-end gap-2 px-6 py-3 border-t border-dark-border bg-dark-bgSecondary">
              <Button variant="default" size="sm"
                onClick={() => setShowAutomation(false)}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
              >
                Cancel
              </Button>
              <Button variant="default" size="sm"
                onClick={() => {
                  const hasCurves = useAutomationStore.getState().curves.some(c => c.points.length > 0);
                  if (hasCurves) {
                    const uiState = useUIStore.getState();
                    if (!uiState.showAutomationLanes) uiState.toggleAutomationLanes();
                  }
                  setShowAutomation(false);
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-accent-primary text-text-inverse border border-accent-primary hover:bg-accent-primary/80 transition-colors"
              >
                OK
              </Button>
            </div>
      </Modal>

    </div>
  );
};
