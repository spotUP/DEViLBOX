/**
 * UI Store - Panel Visibility, UI State
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { persist } from 'zustand/middleware';
import type { PanelType } from '@typedefs/project';
import { MAIN_VIEWS, phoneLayoutShown, type InstrumentsPagePart, type MainView } from './uiViews';
import { useSettingsStore } from './useSettingsStore';
import { useDockLayoutStore, type ViewLayout } from './useDockLayoutStore';
import { clampZoomPercent, ZOOM_DEFAULT_PERCENT } from '@/lib/tracker/patternZoom';
import { markInstrumentEditorOpenStart } from '@/lib/perf/instrumentEditorOpenMarks';
import {
  clampDawBottomPanelHeight, clampDubDeckUserHeight, clampGtStudioTableHeight, clampModulationPanelHeight, clampOrderMatrixHeight,
  clampSidePanelWidth, clampSidePanelWidths, DAW_BOTTOM_PANEL_DEFAULT_HEIGHT, ORDER_MATRIX_DEFAULT_HEIGHT,
  type SidePanelId, type SidePanelWidths,
} from '@/lib/tracker/orderMatrixHeight';

/** The fit-all-channels setting from before the pattern view went fullscreen; null while not fullscreen. */
let fitBeforeFullscreen: boolean | null = null;

/**
 * Fullscreen pattern view fits every channel to the width: entering it turns
 * fit all channels on (the existing fit path recomputes on resize, channel
 * count and song load); leaving it restores the setting the user had, so the
 * manual zoom (trackerZoom, never touched by fit) comes back as it was.
 */
function onEditorFullscreenChange(next: boolean): void {
  const settings = useSettingsStore.getState();
  if (next && fitBeforeFullscreen === null) {
    fitBeforeFullscreen = settings.fitAllChannelsTracker;
    settings.setFitAllChannelsTracker(true);
  } else if (!next && fitBeforeFullscreen !== null) {
    settings.setFitAllChannelsTracker(fitBeforeFullscreen);
    fitBeforeFullscreen = null;
  }
}

/** DJ view debug frame: exact CSS size of the DJ root, optionally CSS-zoomed so a large frame fits the window. */
/** The tracker's bottom panels; one is open at a time (bottomPanel). */
export type BottomPanelId = 'mixer' | 'dub' | 'knobs';

export interface DjLayoutFrame {
  width: number;
  height: number;
  zoom?: number;
}

export type PerformanceQuality = 'high' | 'medium' | 'low';

/**
 * Every id a modal renderer listens for (`modalOpen === '<id>'`). openModal
 * takes only these, so an id nothing renders fails the type-check instead of
 * opening nothing. 'dj-playlist' renders itself and only marks a modal open.
 */
export type ModalId =
  | 'auth' | 'collab' | 'dj-playlist' | 'drumpads' | 'export' | 'help'
  | 'instrumentFx' | 'instruments' | 'masterFx' | 'midi-mapper' | 'midi-wizard'
  | 'moduleInfo' | 'songMetadata' | 'nks-library' | 'nks-wizard' | 'log-viewer' | 'register-view' | 'revisions' | 'settings'
  | 'tips' | 'usb-sid-wizard';

export type StartupJingleStage = 'off' | 'awaiting-gesture' | 'playing' | 'done';

export type TrackerViewMode = 'tracker' | 'grid' | 'pianoroll' | 'matrix' | 'dj' | 'drumpad' | 'vj';

export type DialogCommand =
  | 'interpolate-volume'
  | 'interpolate-effect'
  | 'humanize'
  | 'scale-values'
  | 'transpose-values'
  | 'randomize-values'
  | 'collapse-rows'
  | 'expand-rows'
  | 'find-replace'
  | 'groove-settings'
  | 'scale-volume-block'
  | 'scale-volume-track'
  | 'scale-volume-pattern'
  | 'keyboard-help'
  | 'tempo-tap'
  | 'fade-volume'
  | 'fade-volume-block'
  | 'fade-volume-track'
  | 'fade-volume-pattern'
  | 'remap-instrument-block'
  | 'remap-instrument-track'
  | 'remap-instrument-pattern'
  | 'remap-instrument-song'
  | 'pattern-tool-transpose'
  | 'pattern-tool-split'
  | 'pattern-tool-operands'
  | 'pattern-tool-relocate'
  | 'song-cleanup'
  | 'render-to-sample'
  | 'strum'
  | 'effect-picker'
  | 'undo-history'
  | 'automation'
  | 'collab'
  | 'randomize'
  | 'acid-pattern'
  | 'pattern-length'
  | 'chord-progression';

/** Snapshot of panel visibility for layout presets */
export interface LayoutPreset {
  name: string;
  showInstrumentPanel: boolean;
  showAutomationLanes: boolean;
  showMacroLanes: boolean;
  oscilloscopeVisible: boolean;
  editorFullscreen: boolean;
  trackerViewMode: TrackerViewMode;
  /** Dock layout of the view the preset was saved in. Absent (older presets) = every panel home and shown. */
  dock?: ViewLayout;
}

interface UIStore {
  // State
  visiblePanels: PanelType[];
  trackerZoom: number; // 50-200%: the scale the pattern is drawn at while fit all channels is off
  /** The scale the tracker pattern is drawn at now: the fit scale while fit all channels is on, else trackerZoom / 100 (1 = the base font). Published by PatternEditorCanvas, never persisted. */
  trackerScale: number;
  trackWidthZoom: number; // 0=narrowest (more channels), 6=widest (fewer channels)
  activePanel: PanelType;
  modalOpen: ModalId | null;
  modalData: Record<string, unknown> | null;
  /** The modal a stacked modal was opened over (e.g. the instrument editor under the FX editor); closeModal returns to it. */
  modalReturn: { id: ModalId; data: Record<string, unknown> | null } | null;
  /** How many components/ui/Modal instances are open now (nested modals count each). The global keyboard handler stays off while above 0. Transient, never persisted. */
  openModalCount: number;
  showPatterns: boolean;
  editorFullscreen: boolean;
  showAutomationLanes: boolean;
  /** Amiga Hybrid: the knob column shows its S and Z codes for exact typing; off (the default) = one bar column per knob. */
  showKnobCodes: boolean;
  showMacroLanes: boolean;
  showMacroSlots: boolean;
  patternEditorScrollLeft: number; // Horizontal scroll offset shared with automation lanes
  sidebarCollapsed: boolean;
  /** Debug frame (MCP set_dj_layout_frame): the DJ view root renders at exactly this CSS size, zoomed to fit. Not persisted. */
  djLayoutFrame: DjLayoutFrame | null;
  useHexNumbers: boolean; // Display numbers in hex (true) or decimal (false)
  rowHighlightInterval: number; // Every N rows gets highlight (default 4, FT2 style)
  rowSecondaryHighlightInterval: number; // Every M rows gets stronger highlight (bar, default 16)
  showBeatLabels: boolean; // Show beat.tick labels alongside row numbers
  chordEntryMode: boolean; // Chord entry: spread notes across channels
  blankEmptyCells: boolean; // Hide ---, .., ... etc. for clean pattern view
  centraliseCursor: boolean; // Keep the cursor row in the middle of the pattern grid; off = the cursor moves and the grid scrolls at its edges
  showCurrentRowHighlight: boolean; // Draw the bar on the current row

  // Responsive layout state
  knobPanelCollapsed: boolean;
  /** Expanded synth panel on a MOD sample: the normal sample editor instead of the ProTracker 2 sampler screen. Persisted; additive, so no version bump. */
  modSampleSimpleUI: boolean;
  scCollapsed: boolean;
  cmiCollapsed: boolean;
  /** Order / position matrix above the pattern editor folded up to its handle. Shared by every format view; not persisted, starts expanded. */
  orderMatrixCollapsed: boolean;
  /** TFMX pattern pool beside the pattern editor folded to its strip; persisted, starts folded. */
  tfmxPoolCollapsed: boolean;
  /** Expanded height (px) of that matrix, dragged from its bottom edge. Shared by every format view; persisted. */
  orderMatrixHeight: number;
  /** Height (px) of the GoatTracker Ultra DAW bottom panel, dragged from its top edge; persisted. */
  gtDawBottomPanelHeight: number;
  /** Height (px) of the GoatTracker Ultra Studio table editor, dragged from its top edge; null = default share. Persisted. */
  gtStudioTableHeight: number | null;
  /** Dragged height (px) of the Dub Deck strip; null = sized by its content. Persisted. */
  dubDeckUserHeight: number | null;
  /** Dragged height (px) of the macro and modulator panel in a synth editor; null = sized by its content. Persisted. */
  modulationPanelHeight: number | null;
  /** Macros and modulators unfolded in the instrument editor. Not persisted: every start begins folded. */
  modulationPanelOpen: boolean;
  /** Dragged widths (px) of side panels; an absent id = the panel's default width. Persisted. */
  sidePanelWidths: SidePanelWidths;
  oscilloscopeVisible: boolean;
  autoCompactApplied: boolean; // Track if we've already auto-compacted this session
  showSamplePackModal: boolean;
  showNewInstrumentBrowser: boolean;
  uiVersion: number; // Track UI migrations

  // Performance settings
  performanceQuality: PerformanceQuality; // Auto-adjusted based on FPS

  // Scratch settings
  scratchEnabled: boolean; // Manual scratch toggle (true = always enabled, false = only during playback)
  scratchAcceleration: boolean; // Scroll acceleration for scratch (true = smoothed, false = raw 1:1)
  /** True while a scratch is in progress. Transient, never persisted (not in partialize). */
  scratchActive: boolean;
  platterMass: number; // Turntable platter mass 0-1 (0=CDJ light, 0.5=Technics 1200, 1=heavy)

  activeView: MainView;
  /** Phone only: the Instruments page is the view on screen, and which part of it. `activeView` keeps the view under it, so Tracker, DJ and Pads are found as they were left. Transient. */
  instrumentsPage: InstrumentsPagePart | null;

  // Tracker sub-view state (shared between DOM and GL renderers)
  trackerViewMode: TrackerViewMode;
  gridChannelIndex: number;
  showInstrumentPanel: boolean;

  /**
   * Which SHAPE the Dub Deck draws itself in.
   *
   * 'automatic' follows the connected controller, 'generic' pins the deck's
   * own rows and cards, and a controller layout id pins that controller's
   * physical panel. A layout preference, which is why it lives here and is
   * persisted with the rest of them — asked for on 2026-09-23, "the dub deck
   * in devilbox should match my hw controller layoutwize".
   */
  dubDeckShape: string;


  /**
   * Measured height of the open dub deck strip in px, 0 when it is hidden or
   * unmounted. Transient (not persisted): the pattern editor adds it to its own
   * height to find where its edit row sat with the deck closed.
   */
  dubDeckHeight: number;
  /** THE open bottom panel of the tracker: Mixer, Dub Deck or knob bank, one at a time. Not persisted: every load starts closed. */
  bottomPanel: BottomPanelId | null;
  /** Open `panel` in place of whichever is open, or close it if it is the open one. Closing never touches another panel. */
  setBottomPanelOpen: (panel: BottomPanelId, open: boolean) => void;
  toggleBottomPanel: (panel: BottomPanelId) => void;

  // View Exposé (macOS Mission Control style view switcher)
  viewExposeActive: boolean;
  viewExposeSelectedIdx: number;

  // Transient UI state (not persisted)
  statusMessage: string;
  prevStatusMessage: string;
  pendingCompanionFiles: File[];   // Companion files for multi-file formats (e.g. SMUS instruments)
  pendingAudioFile: File | null;   // Audio sample file pending import (adds sampler instrument)
  pendingTD3File: File | null;     // TD-3 pattern file pending import (.sqs/.seq)
  pendingSunVoxFile: File | null;  // SunVox file pending import (.sunsynth / .sunvox)
  jingleActive: boolean;           // Startup jingle is playing
  /** Startup sequence stage; the boot prompts wait while it is awaiting-gesture or playing. */
  startupJingleStage: StartupJingleStage;
  postJingleActive: boolean;       // Jingle just ended — switch visualizer to logo mode

  // Layout presets (1-4)
  layoutPresets: (LayoutPreset | null)[];
  activeLayoutPreset: number | null;

  // Actions
  togglePanel: (panel: PanelType) => void;
  setActivePanel: (panel: PanelType) => void;
  setTrackerZoom: (zoom: number) => void;
  setTrackerScale: (scale: number) => void;
  increaseTrackZoom: () => void;
  decreaseTrackZoom: () => void;
  openModal: (modalId: ModalId, data?: Record<string, unknown>) => void;
  closeModal: () => void;
  /** Phone: goes to the Instruments page, to the sound of the current instrument or to the list. */
  showInstrumentsPage: (part?: InstrumentsPagePart) => void;
  /** Phone: back from the Instruments page to the view under it. */
  leaveInstrumentsPage: () => void;
  /** Called by components/ui/Modal on open / close; pairs must match. */
  modalMounted: () => void;
  modalUnmounted: () => void;
  togglePatterns: () => void;
  toggleEditorFullscreen: () => void;
  setEditorFullscreen: (v: boolean) => void;
  toggleAutomationLanes: () => void;
  toggleKnobCodes: () => void;
  toggleMacroLanes: () => void;
  toggleMacroSlots: () => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setDjLayoutFrame: (frame: DjLayoutFrame | null) => void;
  setUseHexNumbers: (useHex: boolean) => void;
  setRowHighlightInterval: (interval: number) => void;
  toggleBeatLabels: () => void;
  toggleChordEntryMode: () => void;
  setBlankEmptyCells: (blank: boolean) => void;
  setCentraliseCursor: (on: boolean) => void;
  setShowCurrentRowHighlight: (on: boolean) => void;
  setStatusMessage: (msg: string, carry?: boolean, timeout?: number) => void;

  // Responsive layout actions
  toggleKnobPanelCollapsed: () => void;
  setKnobPanelCollapsed: (collapsed: boolean) => void;
  setModSampleSimpleUI: (simple: boolean) => void;
  toggleSCCollapsed: () => void;
  setSCCollapsed: (collapsed: boolean) => void;
  toggleCMICollapsed: () => void;
  setCMICollapsed: (collapsed: boolean) => void;
  toggleOrderMatrixCollapsed: () => void;
  toggleTfmxPoolCollapsed: () => void;
  /** Set the matrix height; clamped so the pattern editor in a `columnHeight` px column keeps its minimum. */
  setOrderMatrixHeight: (height: number, columnHeight?: number) => void;
  /** Set the DAW bottom panel height; clamped so the piano roll in a `columnHeight` px column keeps its minimum. */
  setGtDawBottomPanelHeight: (height: number, columnHeight?: number) => void;
  /** Set the Studio table height (null resets to the default share); the designer in a `columnHeight` px column keeps its minimum. */
  setGtStudioTableHeight: (height: number | null, columnHeight?: number) => void;
  /** Set the dragged Dub Deck height; null goes back to content height. */
  setDubDeckUserHeight: (height: number | null) => void;
  setModulationPanelHeight: (height: number | null) => void;
  setModulationPanelOpen: (open: boolean) => void;
  /** Set a side panel's width (null = back to its default); the editor in a `rowWidth` px row keeps its minimum. */
  setSidePanelWidth: (id: SidePanelId, width: number | null, rowWidth?: number) => void;
  toggleOscilloscopeVisible: () => void;
  setOscilloscopeVisible: (visible: boolean) => void;
  applyAutoCompact: () => void; // Auto-collapse panels on small screens
  setShowSamplePackModal: (show: boolean) => void;
  setShowNewInstrumentBrowser: (show: boolean) => void;

  // Performance actions
  setPerformanceQuality: (quality: PerformanceQuality) => void;

  // Scratch actions
  setScratchEnabled: (enabled: boolean) => void;
  setScratchAcceleration: (enabled: boolean) => void;
  setScratchActive: (active: boolean) => void;
  setPlatterMass: (mass: number) => void;

  // View switching actions
  setActiveView: (view: MainView) => void;
  toggleActiveView: () => void;

  // Tracker sub-view actions
  setTrackerViewMode: (mode: TrackerViewMode) => void;
  setGridChannelIndex: (index: number) => void;
  setDubDeckShape: (shape: string) => void;
  setDubDeckHeight: (height: number) => void;
  setShowInstrumentPanel: (show: boolean) => void;
  toggleInstrumentPanel: () => void;

  // View Exposé actions
  toggleViewExpose: () => void;
  setViewExposeActive: (active: boolean) => void;
  setViewExposeSelectedIdx: (idx: number) => void;

  // Module import actions
  setPendingCompanionFiles: (files: File[]) => void;
  setPendingAudioFile: (file: File | null) => void;
  setPendingTD3File: (file: File | null) => void;
  setPendingSunVoxFile: (file: File | null) => void;

  // Jingle action
  setStartupJingleStage: (v: StartupJingleStage) => void;
  setJingleActive: (v: boolean) => void;
  setPostJingleActive: (v: boolean) => void;

  // Layout preset actions
  saveLayoutPreset: (slot: number, name?: string) => void;
  loadLayoutPreset: (slot: number) => void;

  // Dialog command (keyboard → dialog bridge)
  dialogOpen: DialogCommand | null;
  showFileBrowser: boolean;
  showChannelNames: boolean;

  // Non-editable song dialog
  nonEditableDialogOpen: boolean;
  openNonEditableDialog: () => void;
  closeNonEditableDialog: () => void;

  // New Song Wizard
  newSongWizardOpen: boolean;
  openNewSongWizard: () => void;
  closeNewSongWizard: () => void;

  // Active system preset (drives instrument filtering)
  activeSystemPreset: string | null;
  setActiveSystemPreset: (id: string | null) => void;

  // Dialog bridge actions
  openDialogCommand: (dialog: DialogCommand) => void;
  closeDialogCommand: () => void;
  setShowFileBrowser: (show: boolean) => void;
  toggleChannelNames: () => void;
}

/** The running auto-revert of a timed status message. */
let statusTimeout: ReturnType<typeof setTimeout> | null = null;

export const useUIStore = create<UIStore>()(
  persist(
    immer((set, get) => ({
      // Initial state
      visiblePanels: ['tracker', 'oscilloscope', 'pattern-list'],
      trackerZoom: 100,
      trackerScale: 1,
      trackWidthZoom: 3,
      activePanel: 'tracker',
      modalOpen: null,
      modalData: null,
      modalReturn: null,
      openModalCount: 0,
      showPatterns: false,
      editorFullscreen: false,
      showAutomationLanes: false,
      showKnobCodes: false,
      showMacroLanes: false,
      showMacroSlots: false,
      patternEditorScrollLeft: 0,
      sidebarCollapsed: false,
      djLayoutFrame: null,
      // Decimal by default (asked for 2026-09-22). FT2 numbers rows and
      // instruments in hex and DEViLBOX followed it, but the row gutter is
      // read as a position in the song far more often than it is used for
      // hex arithmetic. Settings > Number Format still offers Hexadecimal,
      // and an existing install keeps whatever it already persisted.
      useHexNumbers: false,
      rowHighlightInterval: 4, // Highlight every 4th row (FT2 default)
      rowSecondaryHighlightInterval: 16, // Stronger highlight every 16th row (bar lines)
      showBeatLabels: false, // Beat labels off by default
      chordEntryMode: false, // Chord entry off by default
      blankEmptyCells: false, // Show ---, .., ... by default
      centraliseCursor: true,
      showCurrentRowHighlight: true,

      // Responsive layout state (default to expanded/visible)
      knobPanelCollapsed: true, // TB-303 panel ALWAYS collapsed by default
      modSampleSimpleUI: false,
      scCollapsed: true, // SC panel collapsed by default
      cmiCollapsed: false, // CMI panel expanded by default to show rich editor
      orderMatrixCollapsed: false,
      tfmxPoolCollapsed: true,
      orderMatrixHeight: ORDER_MATRIX_DEFAULT_HEIGHT,
      gtDawBottomPanelHeight: DAW_BOTTOM_PANEL_DEFAULT_HEIGHT,
      gtStudioTableHeight: null,
      dubDeckUserHeight: null,
      modulationPanelHeight: null,
      modulationPanelOpen: false,
      sidePanelWidths: {},
      oscilloscopeVisible: true,
      autoCompactApplied: false,
      showSamplePackModal: false,
      showNewInstrumentBrowser: false,
      uiVersion: 8, // Start at v8 to ensure migration runs

      // Performance settings (default to high quality)
      performanceQuality: 'high',

      // Scratch settings
      scratchEnabled: false, // Manual toggle off by default (scratch only during playback)
      scratchAcceleration: true, // Acceleration on by default
      scratchActive: false,
      platterMass: 0.5, // Technics 1200 default

      // View switching
      activeView: 'tracker' as const,
      instrumentsPage: null,

      // Tracker sub-view state
      trackerViewMode: 'tracker' as TrackerViewMode,
      gridChannelIndex: 0,
      showInstrumentPanel: true,

      // Dub Deck shape — follow the hardware unless the user says otherwise.
      dubDeckShape: 'automatic',
      dubDeckHeight: 0,
      bottomPanel: null,

      // Layout presets
      layoutPresets: [null, null, null, null],
      activeLayoutPreset: null,

      // View Exposé
      viewExposeActive: false,
      viewExposeSelectedIdx: 0,

      // Transient state
      statusMessage: 'All Right',
      prevStatusMessage: 'All Right',
      pendingCompanionFiles: [],
      pendingAudioFile: null,
      pendingTD3File: null,
      pendingSunVoxFile: null,
      jingleActive: false,
      startupJingleStage: 'off',
      postJingleActive: false,

      // Dialog bridge (keyboard → dialog)
      dialogOpen: null,
      showFileBrowser: false,
      showChannelNames: true,

      // Non-editable song dialog
      nonEditableDialogOpen: false,

      // New Song Wizard
      newSongWizardOpen: false,

      // Active system preset
      activeSystemPreset: null,

      // Actions
      togglePanel: (panel) =>
        set((state) => {
          const index = state.visiblePanels.indexOf(panel);
          if (index !== -1) {
            state.visiblePanels.splice(index, 1);
          } else {
            state.visiblePanels.push(panel);
          }
        }),

      setActivePanel: (panel) =>
        set((state) => {
          state.activePanel = panel;
          if (!state.visiblePanels.includes(panel)) {
            state.visiblePanels.push(panel);
          }
        }),

      setTrackerZoom: (zoom) => {
        const next = clampZoomPercent(zoom);
        // A manual zoom takes the pattern size into the user's hands: fit all
        // channels goes off for the tracker until the Fit control (or Settings)
        // switches it back on. Also when the value equals the stored one: with
        // fit on, the slider shows the fit result, which may differ from it.
        useSettingsStore.getState().setFitAllChannelsTracker(false);
        set((state) => {
          state.trackerZoom = next;
        });
      },

      setTrackerScale: (scale) =>
        set((state) => {
          if (state.trackerScale !== scale) state.trackerScale = scale;
        }),

      increaseTrackZoom: () =>
        set((state) => { state.trackWidthZoom = Math.min(6, state.trackWidthZoom + 1); }),

      decreaseTrackZoom: () =>
        set((state) => { state.trackWidthZoom = Math.max(0, state.trackWidthZoom - 1); }),

      openModal: (modalId, data) =>
        set((state) => {
          // A phone has the instrument editor as a page of its own: every way into the editor leads there.
          if (modalId === 'instruments' && phoneLayoutShown()) {
            if (state.instrumentsPage === null) markInstrumentEditorOpenStart();
            state.instrumentsPage = 'sound';
            return;
          }
          if (modalId === 'instruments' && state.modalOpen !== 'instruments') markInstrumentEditorOpenStart();
          // shortcut: one level deep; a third stacked modal returns to the second only.
          if (state.modalOpen && state.modalOpen !== modalId) {
            state.modalReturn = { id: state.modalOpen, data: state.modalData };
          } else if (!state.modalOpen) {
            state.modalReturn = null;
          }
          state.modalOpen = modalId;
          state.modalData = data ?? null;
        }),

      closeModal: () =>
        set((state) => {
          const back = state.modalReturn;
          state.modalOpen = back?.id ?? null;
          state.modalData = back?.data ?? null;
          state.modalReturn = null;
        }),

      showInstrumentsPage: (part = 'sound') =>
        set((state) => {
          if (state.instrumentsPage === null) markInstrumentEditorOpenStart();
          state.instrumentsPage = part;
        }),

      leaveInstrumentsPage: () =>
        set((state) => { state.instrumentsPage = null; }),

      modalMounted: () =>
        set((state) => { state.openModalCount += 1; }),

      modalUnmounted: () =>
        set((state) => { state.openModalCount = Math.max(0, state.openModalCount - 1); }),

      togglePatterns: () =>
        set((state) => {
          state.showPatterns = !state.showPatterns;
        }),

      toggleEditorFullscreen: () => {
        onEditorFullscreenChange(!get().editorFullscreen);
        set((state) => {
          state.editorFullscreen = !state.editorFullscreen;
        });
      },

      setEditorFullscreen: (v: boolean) => {
        onEditorFullscreenChange(v);
        set((state) => {
          state.editorFullscreen = v;
        });
      },

      toggleKnobCodes: () =>
        set((state) => {
          state.showKnobCodes = !state.showKnobCodes;
        }),

      toggleAutomationLanes: () =>
        set((state) => {
          state.showAutomationLanes = !state.showAutomationLanes;
        }),

      toggleMacroLanes: () =>
        set((state) => {
          state.showMacroLanes = !state.showMacroLanes;
        }),

      toggleMacroSlots: () =>
        set((state) => {
          state.showMacroSlots = !state.showMacroSlots;
        }),

      toggleSidebar: () =>
        set((state) => {
          state.sidebarCollapsed = !state.sidebarCollapsed;
        }),

      setSidebarCollapsed: (collapsed) =>
        set((state) => {
          state.sidebarCollapsed = collapsed;
        }),

      setDjLayoutFrame: (frame) =>
        set((state) => {
          state.djLayoutFrame = frame;
        }),

      setUseHexNumbers: (useHex) =>
        set((state) => {
          state.useHexNumbers = useHex;
        }),

      setRowHighlightInterval: (interval) =>
        set((state) => {
          state.rowHighlightInterval = Math.max(1, Math.min(32, interval));
        }),

      toggleBeatLabels: () =>
        set((state) => {
          state.showBeatLabels = !state.showBeatLabels;
        }),

      toggleChordEntryMode: () =>
        set((state) => {
          state.chordEntryMode = !state.chordEntryMode;
        }),

      setBlankEmptyCells: (blank) =>
        set((state) => {
          state.blankEmptyCells = blank;
        }),

      setCentraliseCursor: (on) =>
        set((state) => {
          state.centraliseCursor = on;
        }),

      setShowCurrentRowHighlight: (on) =>
        set((state) => {
          state.showCurrentRowHighlight = on;
        }),

      setStatusMessage: (msg, carry = false, timeout = 2000) =>
        set((state) => {
          if (carry) {
            state.prevStatusMessage = msg;
          }
          state.statusMessage = msg;

          // Always cancel any pending auto-revert timer when a new message is set,
          // so a previous timed message can't silently overwrite live progress updates.
          if (statusTimeout) clearTimeout(statusTimeout);
          statusTimeout = null;

          if (timeout > 0) {
            statusTimeout = setTimeout(() => {
              // We need to use the store's set method directly here as we're in a timeout
              const prevMsg = useUIStore.getState().prevStatusMessage;
              useUIStore.getState().setStatusMessage(prevMsg || 'All Right', false, 0);
            }, timeout);
          }
        }),

      // Responsive layout actions
      toggleKnobPanelCollapsed: () =>
        set((state) => {
          state.knobPanelCollapsed = !state.knobPanelCollapsed;
        }),

      setKnobPanelCollapsed: (collapsed) =>
        set((state) => {
          state.knobPanelCollapsed = collapsed;
        }),

      setModSampleSimpleUI: (simple) =>
        set((state) => {
          state.modSampleSimpleUI = simple;
        }),

      toggleSCCollapsed: () =>
        set((state) => {
          state.scCollapsed = !state.scCollapsed;
        }),

      setSCCollapsed: (collapsed) =>
        set((state) => {
          state.scCollapsed = collapsed;
        }),

      toggleCMICollapsed: () =>
        set((state) => {
          state.cmiCollapsed = !state.cmiCollapsed;
        }),

      setCMICollapsed: (collapsed) =>
        set((state) => {
          state.cmiCollapsed = collapsed;
        }),

      toggleOrderMatrixCollapsed: () =>
        set((state) => {
          state.orderMatrixCollapsed = !state.orderMatrixCollapsed;
        }),

      toggleTfmxPoolCollapsed: () =>
        set((state) => {
          state.tfmxPoolCollapsed = !state.tfmxPoolCollapsed;
        }),

      setOrderMatrixHeight: (height, columnHeight) =>
        set((state) => {
          state.orderMatrixHeight = clampOrderMatrixHeight(height, columnHeight);
        }),

      setGtDawBottomPanelHeight: (height, columnHeight) =>
        set((state) => {
          state.gtDawBottomPanelHeight = clampDawBottomPanelHeight(height, columnHeight);
        }),

      setGtStudioTableHeight: (height, columnHeight) =>
        set((state) => {
          state.gtStudioTableHeight = clampGtStudioTableHeight(height, columnHeight);
        }),

      setDubDeckUserHeight: (height) =>
        set((state) => {
          state.dubDeckUserHeight = clampDubDeckUserHeight(height);
        }),

      setModulationPanelOpen: (open) =>
        set((state) => {
          state.modulationPanelOpen = open;
        }),

      setModulationPanelHeight: (height) =>
        set((state) => {
          state.modulationPanelHeight = clampModulationPanelHeight(height);
        }),

      setSidePanelWidth: (id, width, rowWidth) =>
        set((state) => {
          if (width === null) delete state.sidePanelWidths[id];
          else state.sidePanelWidths[id] = clampSidePanelWidth(id, width, rowWidth);
        }),

      toggleOscilloscopeVisible: () =>
        set((state) => {
          state.oscilloscopeVisible = !state.oscilloscopeVisible;
        }),

      setOscilloscopeVisible: (visible) =>
        set((state) => {
          state.oscilloscopeVisible = visible;
        }),

      applyAutoCompact: () =>
        set((state) => {
          const screenHeight = typeof window !== 'undefined' ? window.innerHeight : 1080;

          // Version 4: FT2 toolbar expanded by default
          // Version 5: TB-303 panel expanded by default (was)
          // Version 6: TB-303 panel collapsed by default
          // Version 7: Force TB-303 collapsed even if already at v6
          // Version 8: Nuclear option - force collapse no matter what
          if (state.uiVersion < 8) {
            state.uiVersion = 8;
            state.knobPanelCollapsed = true; // FORCE collapse TB-303 panel
          }

          // Only apply once per session
          if (state.autoCompactApplied) return;
          state.autoCompactApplied = true;

          // If screen height is less than 800px, also hide oscilloscope
          if (screenHeight < 800) {
            state.oscilloscopeVisible = false;
          }
        }),

      setShowSamplePackModal: (show) =>
        set((state) => {
          state.showSamplePackModal = show;
        }),

      setShowNewInstrumentBrowser: (show) =>
        set((state) => {
          state.showNewInstrumentBrowser = show;
        }),

      // Performance actions
      setPerformanceQuality: (quality) =>
        set((state) => {
          state.performanceQuality = quality;
        }),

      // Scratch actions
      setScratchEnabled: (enabled) =>
        set((state) => {
          state.scratchEnabled = enabled;
        }),

      setScratchAcceleration: (enabled) =>
        set((state) => {
          state.scratchAcceleration = enabled;
        }),

      setScratchActive: (active) =>
        set((state) => {
          state.scratchActive = active;
        }),

      setPlatterMass: (mass) =>
        set((state) => {
          state.platterMass = Math.max(0, Math.min(1, mass));
        }),

      // View switching actions
      setActiveView: (view) =>
        set((state) => {
          const prev = state.activeView;
          state.activeView = view;
          state.instrumentsPage = null;

          // Mutual exclusion: stop tracker when entering DJ, stop DJ when leaving DJ
          if (view === 'dj' && prev !== 'dj') {
            // Defer to avoid calling engine mid-store-update.
            //
            // The three modules are reached by dynamic import. This store is a
            // leaf that half the app imports, so pulling the transport and the
            // engines in statically would drag the engine tree into its module
            // evaluation. They used to be CommonJS calls for the same reason,
            // which throw in the browser bundle — so entering the DJ view never
            // stopped the tracker and never muted ToneEngine's master, which is
            // the echo this code exists to prevent.
            setTimeout(() => {
              void Promise.all([
                import('@stores/useTransportStore'),
                import('@engine/TrackerReplayer'),
                import('@engine/ToneEngine'),
              ]).then(([{ useTransportStore }, { getTrackerReplayer }, { getToneEngine }]) => {
                const transport = useTransportStore.getState();
                if (transport.isPlaying) {
                  getTrackerReplayer().stop();
                  transport.stop();
                  getToneEngine().stop();
                }
                // Mute ToneEngine master output to prevent echo —
                // DJ audio goes through DJMixerEngine, not ToneEngine's masterChannel
                getToneEngine().setDJMode(true);
              }).catch(() => { /* not ready */ });
            }, 0);
          } else if (prev === 'dj' && view !== 'dj' && view !== 'vj' && view !== 'drumpad') {
            setTimeout(() => {
              // Unmute ToneEngine master output (no longer in DJ mode)
              void import('@engine/ToneEngine')
                .then(({ getToneEngine }) => { getToneEngine().setDJMode(false); })
                .catch(() => { /* not ready */ });

              void Promise.all([
                import('@stores/useDJStore'),
                import('@engine/dj/DJEngine'),
              ]).then(([{ useDJStore }, { getDJEngineIfActive }]) => {
                const djStore = useDJStore.getState();
                // NEVER stop decks if auto DJ is running — catastrophic at a gig
                const autoDJActive = djStore.autoDJEnabled && djStore.autoDJStatus !== 'idle';
                if (autoDJActive) return;

                const djEngine = getDJEngineIfActive();
                for (const deckId of ['A', 'B', 'C'] as const) {
                  if (djStore.decks[deckId].isPlaying) {
                    djStore.setDeckPlaying(deckId, false);
                    try { djEngine?.getDeck(deckId).stop(); } catch { /* */ }
                  }
                }
              }).catch(() => { /* not ready */ });
            }, 0);
          }
        }),

      toggleActiveView: () =>
        set((state) => {
          state.activeView = state.activeView === 'tracker' ? 'dj' : 'tracker';
          state.instrumentsPage = null;
        }),

      // Tracker sub-view actions
      setTrackerViewMode: (mode) =>
        set((state) => { state.trackerViewMode = mode; }),
      setGridChannelIndex: (index) =>
        set((state) => { state.gridChannelIndex = index; }),
      setDubDeckShape: (shape) =>
        set((state) => { state.dubDeckShape = shape; }),
      setDubDeckHeight: (height) =>
        set((state) => { state.dubDeckHeight = height; }),
      setBottomPanelOpen: (panel, open) =>
        set((state) => {
          if (open) state.bottomPanel = panel;
          else if (state.bottomPanel === panel) state.bottomPanel = null;
        }),
      toggleBottomPanel: (panel) => get().setBottomPanelOpen(panel, get().bottomPanel !== panel),
      setShowInstrumentPanel: (show) =>
        set((state) => { state.showInstrumentPanel = show; }),
      toggleInstrumentPanel: () =>
        set((state) => { state.showInstrumentPanel = !state.showInstrumentPanel; }),

      // View Exposé actions
      toggleViewExpose: () =>
        set((state) => {
          state.viewExposeActive = !state.viewExposeActive;
          if (state.viewExposeActive) {
            // Pre-select current view when opening
            const EXPOSE_VIEWS = ['tracker', 'dj', 'vj'];
            const idx = EXPOSE_VIEWS.indexOf(state.activeView);
            state.viewExposeSelectedIdx = idx >= 0 ? idx : 0;
          }
        }),

      setViewExposeActive: (active) =>
        set((state) => { state.viewExposeActive = active; }),

      setViewExposeSelectedIdx: (idx) =>
        set((state) => { state.viewExposeSelectedIdx = idx; }),
      // Module import actions
      setPendingCompanionFiles: (files) =>
        set((state) => {
          state.pendingCompanionFiles = files;
        }),
      setPendingAudioFile: (file) =>
        set((state) => {
          state.pendingAudioFile = file;
        }),
      setPendingTD3File: (file) =>
        set((state) => {
          state.pendingTD3File = file;
        }),
      setPendingSunVoxFile: (file) =>
        set((state) => {
          state.pendingSunVoxFile = file;
        }),

      setStartupJingleStage: (v) =>
        set((state) => {
          state.startupJingleStage = v;
        }),

      setJingleActive: (v) =>
        set((state) => {
          state.jingleActive = v;
        }),

      setPostJingleActive: (v) =>
        set((state) => {
          state.postJingleActive = v;
        }),

      // Layout preset actions
      saveLayoutPreset: (slot, name) =>
        set((state) => {
          state.layoutPresets[slot] = {
            name: name || `Layout ${slot + 1}`,
            showInstrumentPanel: state.showInstrumentPanel,
            showAutomationLanes: state.showAutomationLanes,
            showMacroLanes: state.showMacroLanes,
            oscilloscopeVisible: state.oscilloscopeVisible,
            editorFullscreen: state.editorFullscreen,
            trackerViewMode: state.trackerViewMode,
            dock: useDockLayoutStore.getState().layouts[state.activeView],
          };
          state.activeLayoutPreset = slot;
        }),

      loadLayoutPreset: (slot) => {
        const loaded = get().layoutPresets[slot];
        if (loaded) {
          onEditorFullscreenChange(loaded.editorFullscreen);
          useDockLayoutStore.getState().setViewLayout(get().activeView, loaded.dock ?? null);
        }
        set((state) => {
          const preset = state.layoutPresets[slot];
          if (!preset) return;
          state.showInstrumentPanel = preset.showInstrumentPanel;
          state.showAutomationLanes = preset.showAutomationLanes;
          state.showMacroLanes = preset.showMacroLanes;
          state.oscilloscopeVisible = preset.oscilloscopeVisible;
          state.editorFullscreen = preset.editorFullscreen;
          state.trackerViewMode = preset.trackerViewMode;
          state.activeLayoutPreset = slot;
        });
      },

      // Non-editable song dialog actions
      openNonEditableDialog: () =>
        set((state) => { state.nonEditableDialogOpen = true; }),
      closeNonEditableDialog: () =>
        set((state) => { state.nonEditableDialogOpen = false; }),

      // New Song Wizard actions
      openNewSongWizard: () =>
        set((state) => { state.newSongWizardOpen = true; }),
      closeNewSongWizard: () =>
        set((state) => { state.newSongWizardOpen = false; }),

      // Active system preset actions
      setActiveSystemPreset: (id) =>
        set((state) => { state.activeSystemPreset = id; }),

      // Dialog bridge actions
      openDialogCommand: (dialog) =>
        set((state) => { state.dialogOpen = dialog; }),

      closeDialogCommand: () =>
        set((state) => { state.dialogOpen = null; }),

      setShowFileBrowser: (show) =>
        set((state) => { state.showFileBrowser = show; }),

      toggleChannelNames: () =>
        set((state) => { state.showChannelNames = !state.showChannelNames; }),
    })),
    {
      name: 'devilbox-ui-settings',
      // v2 (2026-10-14): trackerZoom scales the whole pattern (fonts and columns),
      // where v1 scaled only the row height. A v1 value would now read as a
      // different size, so it starts again at the default.
      version: 2,
      migrate: (persistedState, version) => {
        const state = (persistedState ?? {}) as Record<string, unknown>;
        if (version < 2 && 'trackerZoom' in state) state.trackerZoom = ZOOM_DEFAULT_PERCENT;
        return state;
      },
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Record<string, unknown>) };
        // Validate activeView — reset to 'tracker' if persisted value is invalid
        const validViews: readonly string[] = MAIN_VIEWS;
        // Live mode became the clip launcher (GF-8): a setting that names it opens the launcher.
        const old = (persisted ?? {}) as Record<string, unknown>;
        if (old.activeView === 'live' || old.isLiveMode === true) merged.activeView = 'launcher';
        if (merged.activeView && !validViews.includes(merged.activeView as string)) {
          console.warn(`[useUIStore] Invalid persisted activeView "${merged.activeView}", resetting to "tracker"`);
          merged.activeView = 'tracker';
        }
        merged.orderMatrixHeight = clampOrderMatrixHeight(merged.orderMatrixHeight);
        merged.gtDawBottomPanelHeight = clampDawBottomPanelHeight(merged.gtDawBottomPanelHeight);
        merged.gtStudioTableHeight = clampGtStudioTableHeight(merged.gtStudioTableHeight);
        merged.dubDeckUserHeight = clampDubDeckUserHeight(merged.dubDeckUserHeight);
        merged.modulationPanelHeight = clampModulationPanelHeight(merged.modulationPanelHeight);
        merged.sidePanelWidths = clampSidePanelWidths(merged.sidePanelWidths);
        return merged;
      },
      partialize: (state) => ({
        // Only persist layout preferences, not transient UI state
        showPatterns: state.showPatterns,
        showAutomationLanes: state.showAutomationLanes,
        // No version step: a stored setting without this key takes the default (bars) through `merge` below.
        showKnobCodes: state.showKnobCodes,
        showMacroLanes: state.showMacroLanes,
        showMacroSlots: state.showMacroSlots,
        knobPanelCollapsed: state.knobPanelCollapsed,
        modSampleSimpleUI: state.modSampleSimpleUI,
        scCollapsed: state.scCollapsed,
        cmiCollapsed: state.cmiCollapsed,
        orderMatrixHeight: state.orderMatrixHeight,
        tfmxPoolCollapsed: state.tfmxPoolCollapsed,
        gtDawBottomPanelHeight: state.gtDawBottomPanelHeight,
        gtStudioTableHeight: state.gtStudioTableHeight,
        dubDeckUserHeight: state.dubDeckUserHeight,
        modulationPanelHeight: state.modulationPanelHeight,
        sidePanelWidths: state.sidePanelWidths,
        oscilloscopeVisible: state.oscilloscopeVisible,
        sidebarCollapsed: state.sidebarCollapsed,
        trackerZoom: state.trackerZoom,
        trackWidthZoom: state.trackWidthZoom,
        useHexNumbers: state.useHexNumbers,
        rowHighlightInterval: state.rowHighlightInterval,
        showBeatLabels: state.showBeatLabels,
        chordEntryMode: state.chordEntryMode,
        blankEmptyCells: state.blankEmptyCells,
        centraliseCursor: state.centraliseCursor,
        showCurrentRowHighlight: state.showCurrentRowHighlight,
        performanceQuality: state.performanceQuality,
        scratchEnabled: state.scratchEnabled,
        scratchAcceleration: state.scratchAcceleration,
        platterMass: state.platterMass,
        activeView: state.activeView,
        trackerViewMode: state.trackerViewMode,
        gridChannelIndex: state.gridChannelIndex,
        showInstrumentPanel: state.showInstrumentPanel,
        dubDeckShape: state.dubDeckShape,
        layoutPresets: state.layoutPresets,
        activeLayoutPreset: state.activeLayoutPreset,
        uiVersion: state.uiVersion,
      }),
    }
  )
);
