/**
 * App - Main application component
 */

import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { lazyNoSuspend } from '@/lib/perf/lazyNoSuspend';
import { useShallow } from 'zustand/react/shallow';
import { AppLayout } from '@components/layout/AppLayout';
import { TrackerView } from '@components/tracker/TrackerView';
import { StatusBar } from '@components/layout/StatusBar';
import { useAudioStore, useTrackerStore, useUIStore } from './stores';
import { setPanelPoppedOut, usePanelPoppedOut } from '@stores/useDockLayoutStore';
import { useMIDIStore } from './stores/useMIDIStore';
// Side effect: a persisted Auto FX switch re-arms its song watcher at boot.
import './stores/useAutoFxStore';
import { getMIDIManager } from './midi/MIDIManager';
import { initMaschineHIDBridge } from './midi/MaschineHIDBridge';
import { KKDawProvider } from './hooks/useKKDawIntegration';
import { useDJStore } from './stores/useDJStore';
import { useSettingsStore } from './stores/useSettingsStore';
import { useHistoryStore } from './stores/useHistoryStore';
import { useButtonMappings } from './hooks/midi/useButtonMappings';
import { useMIDIActions } from './hooks/useMIDIActions';
import { useMIDIPadRouting } from './hooks/drumpad/useMIDIPadRouting';
import { useXTouchFeedback } from './hooks/useXTouchFeedback';
import { useProjectPersistence } from './hooks/useProjectPersistence';
import { saveSong } from '@lib/export/songSave';
import { useGlobalKeyboardHandler } from './hooks/useGlobalKeyboardHandler';
import { initKeyboardRouter, destroyKeyboardRouter } from './engine/keyboard/KeyboardRouter';
import { useCloudSync } from './hooks/useCloudSync';
import { useMediaSession } from './hooks/useMediaSession';
import { useScreenWakeLock } from './hooks/useScreenWakeLock';
import { setupCloudSyncSubscribers } from './lib/cloudSyncSubscribers';
import { setupInstrumentSelectionSync } from './midi/instrumentSelectionWiring';
import { getToneEngine } from '@engine/ToneEngine';
import { installSettingsLiveApply } from '@engine/settingsLiveApply';
import { followVoiceEffects } from '@engine/sidVoiceEffects';
import { beginStartupSequence, closeStartDialog, openStartDialog, showStartPunchLine } from '@lib/startup/startupSequence';
import { holdRevealUntil, reportRevealPartWhenPainted } from '@lib/startup/revealGate';
import { BootLook } from '@lib/startup/BootLook';
import type { EffectConfig } from './types/instrument';
import { Zap, Music, Sliders, Download, List } from 'lucide-react';
import { ToastNotification } from '@components/ui/ToastNotification';
import { JukeboxPanel } from '@components/jukebox/JukeboxPanel';
import { XyPadBar } from '@components/xypad/XyPadBar';
import { PopOutWindow } from '@components/ui/PopOutWindow';
import { SharePrompt } from '@components/share/SharePrompt';
import { ShareReview } from '@components/share/ShareReview';
import { openShareHash, openAuthorHash } from '@lib/share/shareService';
import { watchShareInbox } from '@lib/share/shareInbox';
import { UpdateNotification } from '@components/ui/UpdateNotification';
import { SynthErrorDialog } from '@components/ui/SynthErrorDialog';
import { PluginPermissionDialog } from '@components/plugins/PluginPermissionDialog';
import { USBSIDWizard } from '@components/dialogs/USBSIDWizard';
import { MIDIControllerWizard } from '@components/dialogs/MIDIControllerWizard';
import { MIDIMapperModal } from '@components/midi/MIDIMapperModal';
import { NKSSetupWizard } from '@components/dialogs/NKSSetupWizard';
import { NKSLibraryModal } from '@components/midi/NKSLibraryModal';
import { RomUploadDialog } from '@components/ui/RomUploadDialog';
import { ModlandContributionModal } from '@components/modland/ModlandContributionModal';
import { useModlandContributionModal } from '@stores/useModlandContributionModal';
import { ImportDBXDialog } from '@components/dialogs/ImportDBXDialog';
import { ImportInstrumentDialog } from '@components/dialogs/ImportInstrumentDialog';
import { ImportTD3Dialog } from '@components/dialogs/ImportTD3Dialog';
import { Button } from '@components/ui/Button';
import { useVersionCheck } from '@hooks/useVersionCheck';
import { useDevServerStatus } from '@hooks/useDevServerStatus';
import { DevServerDownBanner } from '@components/ui/DevServerDownBanner';
import { usePatternPlayback } from '@hooks/audio/usePatternPlayback';
import { useAutomationRecording } from '@hooks/useAutomationRecording';
import { useGlobalPTT } from '@hooks/useGlobalPTT';
import { GlobalDragDropHandler } from '@components/ui/GlobalDragDropHandler';
import { addSonixInstruments } from '@/lib/song/addSonixInstruments';
import { PendingAudioImportHost } from '@components/dialogs/ImportAudioDialog';
import { notify } from '@stores/useNotificationStore';
import { tellSoundNeedsHttps } from '@/lib/soundNeedsHttps';
import { loadFile } from '@lib/file/UnifiedFileLoader';
import { isPresetFile } from '@/lib/presetImport';
import { openSong, classifySong } from '@lib/song/openSong';
import { handleSelectaLinkOnBoot } from '@/lib/share/selectaLink';
import { openUserSong } from '@lib/song/openUserSong';
import { pickCompanionsFromDrop } from '@lib/import/companionDrop';
import { expectedCompanionNames } from '@lib/import/companionResolver';
import { companionRelativeName } from '@lib/import/companionRelativeName';
import { applyDbiToLoadedTd3, isTd3Drop, td3DropCompanions } from '@lib/import/td3SidecarDrop';
import { runPrefetchIfNeeded } from '@/lib/SamplePackPrefetcher';
import { PeerMouseCursor } from '@components/collaboration/PeerMouseCursor';
import { PeerVideoWindow } from '@components/collaboration/PeerVideoWindow';
import { ExposeOverlay } from '@components/ui/ExposeOverlay';
import { GlobalConfirmDialog } from '@components/common/GlobalConfirmDialog';
import { reportLoadFailure } from '@/lib/song/reportLoadFailure';
import { DJErrorBoundary } from './components/dj/DJErrorBoundary';
import { TourOverlay } from './components/tour/TourOverlay';
import { TutorialPanel } from './components/tour/TutorialPanel';
import { useTourStore } from '@stores/useTourStore';
import { ViewActiveContext } from '@hooks/useFrameGate';
import { DockHost } from '@components/layout/dock/DockHost';
import { useRegisterOpenModal } from '@components/ui/useRegisterOpenModal';
import { DevilboxLogo } from '@components/ui/DevilboxLogo';

// Lazy-loaded components for better startup performance
const HelpModal = lazy(() => import('./components/help/HelpModal').then(m => ({ default: m.HelpModal })));
const LogViewerModal = lazy(() => import('@components/dialogs/LogViewerModal').then(m => ({ default: m.LogViewerModal })));
const RegisterViewModal = lazy(() => import('@components/dialogs/RegisterViewModal').then(m => ({ default: m.RegisterViewModal })));
const ExportDialog = lazy(() => import('@lib/export/ExportDialog').then(m => ({ default: m.ExportDialog })));
// Named loader: App also calls it while idle, so the first open does not wait on the fetch.
// Not React.lazy: that suspends on first render even when preloaded, and React
// then delays the reveal 300 ms (see lazyNoSuspend).
const EditInstrumentModal = lazyNoSuspend(() => import('@components/instruments/EditInstrumentModal').then(m => ({ default: m.EditInstrumentModal })));
const EffectsEditor = lazy(() => import('@components/effects').then(m => ({ default: m.EffectsEditor })));
const InstrumentEffectsModal = lazy(() => import('@components/effects').then(m => ({ default: m.InstrumentEffectsModal })));
const EffectParameterEditor = lazy(() => import('@components/effects').then(m => ({ default: m.EffectParameterEditor })));
const TD3PatternDialog = lazy(() => import('@components/midi/TD3PatternDialog').then(m => ({ default: m.TD3PatternDialog })));
const ClipLauncherView = lazy(() => import('@components/launcher/ClipLauncherView'));
const DrumPadManager = lazy(() => import('@components/drumpad/DrumPadManager').then(m => ({ default: m.DrumPadManager })));
const TipOfTheDay = lazy(() => import('@components/dialogs/TipOfTheDay').then(m => ({ default: m.TipOfTheDay })));
const SamplePackBrowser = lazy(() => import('@components/instruments/SamplePackBrowser').then(m => ({ default: m.SamplePackBrowser })));
const InstrumentEditorPopout = lazy(() => import('./components/instruments/InstrumentEditorPopout').then(m => ({ default: m.InstrumentEditorPopout })));
const HardwareUIPopout = lazy(() => import('./components/instruments/HardwareUIPopout').then(m => ({ default: m.HardwareUIPopout })));
const OscilloscopePopout = lazy(() => import('./components/visualization/OscilloscopePopout').then(m => ({ default: m.OscilloscopePopout })));
const DJView = lazy(() => import('./components/dj/DJView').then(m => ({ default: m.DJView })));
const VJView = lazy(() => import('./components/vj/VJView').then(m => ({ default: m.VJView })));
const FileBrowser = lazy(() => import('@components/dialogs/FileBrowser').then(m => ({ default: m.FileBrowser })));
const AuthModal = lazy(() => import('@components/dialogs/AuthModal').then(m => ({ default: m.AuthModal })));
const SongMetadataModal = lazy(() => import('@components/dialogs/SongMetadataModal').then(m => ({ default: m.SongMetadataModal })));
const ModuleInfoModal = lazy(() => import('@components/dialogs/ModuleInfoModal').then(m => ({ default: m.ModuleInfoModal })));
const SettingsModal = lazy(() => import('@components/dialogs/SettingsModal').then(m => ({ default: m.SettingsModal })));
const RevisionBrowserDialog = lazy(() => import('@components/dialogs/RevisionBrowserDialog').then(m => ({ default: m.RevisionBrowserDialog })));

const DesignSystemPage = lazy(() => import('./components/design-system/DesignSystemPage').then(m => ({ default: m.DesignSystemPage })));
const IsolatedComponent = lazy(() => import('./components/design-system/IsolatedComponent').then(m => ({ default: m.IsolatedComponent })));

// Embed mode: lightweight pattern editor for iframe embedding
const PatternEditorEmbed = lazy(() => import('./components/embed/PatternEditorEmbed').then(m => ({ default: m.PatternEditorEmbed })));

/** Wrapper that intercepts #/design-system before App mounts its hooks. */
function AppRouter() {
  const [isDesignSystem, setIsDesignSystem] = useState(window.location.hash === '#/design-system');
  useEffect(() => {
    const handler = () => setIsDesignSystem(window.location.hash === '#/design-system');
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  useEffect(() => {
    // Handle ?view=xxx or #/_view=xxx to switch to a specific view
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    const hashMatch = window.location.hash.match(/_view=(\w+)/);
    const requestedView = viewParam || hashMatch?.[1];
    if (requestedView) {
      setTimeout(() => {
        useUIStore.getState().setActiveView(requestedView as never);
      }, 500);
    }
    // Selecta share links: ?song=<source/path>&sub=&t= and ?playlist= (view is handled above)
    handleSelectaLinkOnBoot(window.location.search);
  }, []);

  // Embed mode: ?embed=pattern-editor — minimal pattern editor for iframe embedding
  const params0 = new URLSearchParams(window.location.search);
  const embedMode = params0.get('embed');
  const rendersApp = embedMode !== 'pattern-editor' && !isDesignSystem && !params0.get('_isolate');
  // Routes without App report the shell part themselves (App does it for its own screens).
  useEffect(() => { if (!rendersApp) reportRevealPartWhenPainted('app'); }, [rendersApp]);
  if (embedMode === 'pattern-editor') {
    return <Suspense fallback={<div style={{ background: '#0d0d0d', color: '#6b6b80', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'var(--app-vh)', fontFamily: 'monospace' }}>Loading pattern editor...</div>}><PatternEditorEmbed /></Suspense>;
  }

  if (isDesignSystem) {
    return <Suspense fallback={<div style={{ background: '#121218', color: '#6b6b80', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'var(--app-vh)' }}>Loading design system...</div>}><DesignSystemPage /></Suspense>;
  }

  // Component isolation mode for split-screen comparison
  const params = new URLSearchParams(window.location.search);
  const isolate = params.get('_isolate');
  if (isolate) {
    return <Suspense fallback={<div style={{ background: '#0d0d0d', color: '#666', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'var(--app-vh)', fontFamily: 'monospace' }}>Loading {isolate}...</div>}><IsolatedComponent name={isolate} /></Suspense>;
  }
  return <App />;
}

/** Thin wrapper to subscribe to the modland contribution modal store */
function ModlandContributionWrapper() {
  const isOpen = useModlandContributionModal((s) => s.isOpen);
  const filename = useModlandContributionModal((s) => s.filename);
  const hash = useModlandContributionModal((s) => s.hash);
  return (
    <ModlandContributionModal
      isOpen={isOpen}
      onClose={() => useModlandContributionModal.getState().closeModal()}
      onDismiss={() => useModlandContributionModal.getState().dismissForFile()}
      filename={filename}
      hash={hash}
    />
  );
}

/**
 * A lone dropped file has no siblings to look for. When its NAME says the
 * format keeps its samples in a second file, the failure names that file
 * instead of reading as "this format does not work" — "only TFMX loads, and
 * only when both files are dropped by hand" (2026-09-22).
 */
function withCompanionHint(file: File, companionFiles: Map<string, ArrayBuffer> | undefined, message: string): string {
  if (companionFiles && companionFiles.size > 0) return message;
  const expected = expectedCompanionNames(file.name);
  if (expected.length === 0 || expected.some((name) => message.includes(name))) return message;
  return `${message}\n\nThis format keeps its samples in a second file. Drop it together with the module: ${expected.join(' or ')}`;
}

/** Whoever played on the USBSID-Pico before it was unplugged gets it back. */
const boardPluggedIn = (kind: 'webusb' | 'webserial'): void => {
  void import('@lib/sid/SIDHardwareManager')
    .then(({ getSIDHardwareManager }) => getSIDHardwareManager().boardPluggedIn(kind))
    .catch((err) => console.warn('[USB-SID-Pico] board not reopened:', err));
};

function App() {
  // Check for application updates
  const { updateAvailable, latestVersion, currentVersion, refresh } = useVersionCheck();
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const isDevServerDown = useDevServerStatus();
  // PERFORMANCE: Use useShallow to prevent re-renders on unrelated audio store changes
  const { initialized, contextState, setInitialized, setContextState, setToneEngineInstance, setAnalyserNode, setFFTNode } = useAudioStore(
    useShallow((state) => ({
      initialized: state.initialized,
      contextState: state.contextState,
      setInitialized: state.setInitialized,
      setContextState: state.setContextState,
      setToneEngineInstance: state.setToneEngineInstance,
      setAnalyserNode: state.setAnalyserNode,
      setFFTNode: state.setFFTNode,
    }))
  );
  const {
    showSamplePackModal, setShowSamplePackModal, applyAutoCompact,
    activeView, toggleActiveView,
    showFileBrowser, setShowFileBrowser,
    instrumentsPage, leaveInstrumentsPage,
  } = useUIStore();
  // A phone's Instruments page is a view beside the five of activeView, which keeps the view under it.
  const view = instrumentsPage ? 'instruments' : activeView;
  const instrumentEditorPoppedOut = usePanelPoppedOut('instrument-editor');
  const hardwareUiPoppedOut = usePanelPoppedOut('hardware-ui');
  const masterEffectsPoppedOut = usePanelPoppedOut('master-effects');
  const instrumentEffectsPoppedOut = usePanelPoppedOut('instrument-effects');
  const oscilloscopePoppedOut = usePanelPoppedOut('visualizer');
  const vjPoppedOut = usePanelPoppedOut('vj-output');
  const [initError, setInitError] = useState<string | null>(null);
  /**
   * The jukebox: a corpus sweep with one-keystroke fault reporting.
   *
   * Opened with Ctrl+Shift+J, and deliberately not persisted — it is a
   * testing tool, and a panel that reopens itself on every boot would be in
   * the way of the actual work.
   */
  const [jukeboxOpen, setJukeboxOpen] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);
  const [editingEffect, setEditingEffect] = useState<{ effect: EffectConfig; channelIndex: number | null } | null>(null);
  useRegisterOpenModal(editingEffect !== null);
  const [pendingSongFile, setPendingSongFile]             = useState<File | null>(null);
  const [pendingInstrumentFile, setPendingInstrumentFile] = useState<File | null>(null);
  const djModeActive = useDJStore(s => s.djModeActive);
  const pendingTD3File = useUIStore(s => s.pendingTD3File);

  // Modal state from store (single source of truth for DOM + WebGL)
  const modalOpen = useUIStore(s => s.modalOpen);
  const modalData = useUIStore(s => s.modalData);
  const showPatterns = useUIStore(s => s.showPatterns);
  const { openModal, closeModal, togglePatterns } = useUIStore();

  const { showPatternDialog: showTD3Pattern, closePatternDialog } = useMIDIStore();

  // Startup sequence (src/lib/startup/startupSequence.ts): the jingle asset loads
  // now; song loads wait for the jingle. Exactly one blocking dialog opens at
  // start, and closing it (closeStartDialog) is the gesture that starts the jingle.
  useEffect(() => { beginStartupSequence(); }, []);
  // One punch line in the status field once the tracker is ready (once per page load, strict mode included).
  useEffect(() => { void showStartPunchLine(); }, []);

  // Fetch the instrument editor chunk while idle. Without this the first open
  // shows nothing (Suspense fallback is null) until the whole chunk has loaded.
  useEffect(() => {
    const preload = () => { EditInstrumentModal.preload().catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(preload, { timeout: 10000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(preload, 3000);
    return () => window.clearTimeout(id);
  }, []);

  // The one start dialog: Tip of the day / What's new on every start, or the
  // collaboration modal for a ?collab=CODE link.
  useEffect(() => {
    openStartDialog(currentVersion.buildNumber);
    // The tips dialog is a lazy chunk; the app shows with it, not before it (revealGate.ts).
    if (useUIStore.getState().modalOpen === 'tips') holdRevealUntil('start-dialog', import('@components/dialogs/TipOfTheDay'));
  }, [currentVersion.buildNumber]);

  // The app's first real screen (or its error screen) is committed: the shell part
  // reports once fonts are in and it has painted. Child parts (pattern grid, lazy
  // fallbacks) expected themselves in this same commit, before this parent effect.
  useEffect(() => {
    if (initialized || initError) reportRevealPartWhenPainted('app');
  }, [initialized, initError]);

  // A share link (/s/... or #share=...) opens its song (no autoplay); SharePrompt then offers Play.
  useEffect(() => {
    if (openAuthorHash(window.location.hash)) notify.success('Author link opened. Changes sent to your shared songs will show up here.');
    void openShareHash(window.location.href).catch((e: unknown) => notify.error(e instanceof Error ? e.message : 'Could not open the share link.'));
    return watchShareInbox();
  }, []);

  // Cloud sync: pull on login, push on local mutations
  useCloudSync();

  // Tell the OS we are a media player, so Bluetooth car kits open the audio
  // stream for us and the dashboard shows the tune instead of nothing.
  useMediaSession();
  // Keep the screensaver and display sleep away while anything plays.
  useScreenWakeLock();
  useEffect(() => { setupCloudSyncSubscribers(); }, []);
  useEffect(() => setupInstrumentSelectionSync(), []);

  // Auto-reconnect SID hardware (WebUSB/ASID) from saved settings
  useEffect(() => {
    import('@lib/sid/SIDHardwareManager').then(({ initSIDHardwareFromSettings }) => {
      initSIDHardwareFromSettings();
    });
  }, []);

  // Detect USB-SID-Pico plug-in and show setup wizard
  useEffect(() => {
    if (!navigator.usb) return;
    const handleConnect = (ev: USBConnectionEvent) => {
      const d = ev.device;
      if (d.vendorId === 0xCAFE && d.productId === 0x4011) {
        console.log('[USB-SID-Pico] Device plugged in:', d.productName);
        const settings = useSettingsStore.getState();
        // Only show wizard if not already configured for WebUSB
        if (settings.sidHardwareMode !== 'webusb') {
          useUIStore.getState().openModal('usb-sid-wizard');
        } else {
          boardPluggedIn('webusb');
        }
      }
    };
    navigator.usb.addEventListener('connect', handleConnect);
    return () => navigator.usb.removeEventListener('connect', handleConnect);
  }, []);

  // The same over Web Serial; the browser only reports ports the user has allowed
  useEffect(() => {
    const serial = (navigator as Navigator & { serial?: EventTarget }).serial;
    if (!serial) return;
    const handleConnect = () => boardPluggedIn('webserial');
    serial.addEventListener('connect', handleConnect);
    return () => serial.removeEventListener('connect', handleConnect);
  }, []);

  // Auto-initialize MIDI on mount (zero-click setup)
  useEffect(() => {
    const midiStore = useMIDIStore.getState();
    
    // Only auto-init if not already initialized
    if (!midiStore.isInitialized && midiStore.isSupported !== false) {
      // Try to init MIDI in background
      midiStore.init().then(success => {
        if (success) {
          console.log('✅ [App] MIDI auto-initialized successfully');
          initMaschineHIDBridge();
          
          // Auto-select device if only one available
          const state = useMIDIStore.getState();
          if (state.inputDevices.length === 1 && !state.selectedInputId) {
            const deviceId = state.inputDevices[0].id;
            state.selectInput(deviceId).then(() => {
              console.log('✅ [App] Auto-selected MIDI device:', state.inputDevices[0].name);
              
              // Show toast notification
              notify.success(`MIDI Connected: ${state.inputDevices[0].name}`, 3000);
            });
          }
        } else {
          // Init failed — likely permissions denied or not supported
          console.log('⚠️ [App] MIDI auto-init failed (permissions or unsupported)');
        }
      }).catch(err => {
        console.warn('[App] MIDI auto-init error:', err);
      });
    }
  }, []); // Run once on mount

  // Detect new MIDI controller connection and show setup wizard
  useEffect(() => {
    const midiStore = useMIDIStore.getState();
    if (!midiStore.isInitialized) return;

    const manager = getMIDIManager();
    let prevInputCount = midiStore.inputDevices.length;

    const unsub = manager.onDeviceChange(() => {
      const state = useMIDIStore.getState();
      const newCount = state.inputDevices.length;
      // Show wizard when a new input device appears (not on disconnect)
      if (newCount > prevInputCount && newCount > 0) {
        const ui = useUIStore.getState();
        if (!ui.modalOpen) {
          ui.openModal('midi-wizard');
        }
      }
      prevInputCount = newCount;
    });

    return unsub;
  }, []);

  // Background sample pack download on first run
  useEffect(() => {
    runPrefetchIfNeeded((completed, total) => {
      if (completed === total) {
        // Done — let the status bar revert naturally
        useUIStore.getState().setStatusMessage('SAMPLES READY', false, 2000);
      } else {
        // Persistent message until complete (timeout = 0)
        useUIStore.getState().setStatusMessage(
          `SAMPLES ${completed}/${total}`,
          false,
          0
        );
      }
    });
  }, []);

  // Register MIDI button mappings for transport/navigation control
  useButtonMappings();

  // Register MIDI CC mappings for TB-303 parameters and tracker actions
  useMIDIActions();

  // Route MIDI pad notes (36-43) to drum pads in DJ / VJ views
  useMIDIPadRouting();

  // X-Touch motor fader / ring / LED feedback (always active regardless of view)
  useXTouchFeedback();

  // Pattern playback engine - mounted at App level so it persists across view switches
  // (tracker/grid/arrangement/303). Previously in TrackerView which caused audio cutoff
  // when switching views and inability to stop playback from other views.
  usePatternPlayback();

  // Automation recording lives here so knob moves record in every view, not only with the Automation panel open.
  useAutomationRecording();

  // Register global keyboard shortcuts from active scheme
  useGlobalKeyboardHandler();

  // Global push-to-talk (Cmd+Alt+Space) — works from any view
  useGlobalPTT();

  const { updateMasterEffect } = useAudioStore();

  // Apply auto-compact mode on small screens (runs once on mount)
  useEffect(() => {
    applyAutoCompact();
  }, [applyAutoCompact]);

  useProjectPersistence();

  // Initialize KeyboardRouter once at app startup
  useEffect(() => {
    initKeyboardRouter();
    return () => {
      destroyKeyboardRouter();
    };
  }, []);

  useEffect(() => {
    // Initialize audio engine
    const initAudio = async () => {
      try {
        const engine = getToneEngine();

        // Store engine instance in store
        setToneEngineInstance(engine);
        setAnalyserNode(engine.analyser);
        setFFTNode(engine.fft);

        // Sync store volume/gain values to engine (store defaults may differ from engine constructor)
        const audioState = useAudioStore.getState();
        engine.setMasterVolume(audioState.masterVolume);
        engine.setSampleBusGain(audioState.sampleBusGain);
        engine.setSynthBusGain(audioState.synthBusGain);
        engine.setMasterMute(audioState.masterMuted);

        // Set initial context state
        setContextState(engine.getContextState() as 'suspended' | 'running' | 'closed');
        setInitialized(true);
        tellSoundNeedsHttps();

        
        // Show hardware preset notification
        useUIStore.getState().setStatusMessage('HARDWARE PRESETS READY', false, 5000);
      } catch (error) {
        console.error('Failed to initialize audio engine:', error);
        setInitError(error instanceof Error ? error.message : 'Unknown error');
      }
    };

    initAudio();
  }, []);

  // Initialize ASID device manager only when ASID is enabled in settings
  // (requestMIDIAccess with sysex:true triggers a browser permission prompt)
  const asidEnabled = useSettingsStore(state => state.asidEnabled);
  useEffect(() => {
    if (!asidEnabled) return;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) return;

    let unsubscribe: (() => void) | undefined;

    (async () => {
      const { getASIDDeviceManager } = await import('@lib/sid/ASIDDeviceManager');
      const mgr = getASIDDeviceManager();
      await mgr.init();

      // Auto-select first device if one is already connected
      const settings = useSettingsStore.getState();
      const devices = mgr.getDevices();
      if (devices.length > 0 && !settings.asidDeviceId) {
        settings.setAsidDeviceId(devices[0].id);
        mgr.selectDevice(devices[0].id);
      }

      // Listen for hot-plug events
      unsubscribe = mgr.onStateChange((state) => {
        const s = useSettingsStore.getState();
        if (state.devices.length > 0 && !s.asidDeviceId) {
          // Auto-select first ASID device on plug-in
          s.setAsidDeviceId(state.devices[0].id);
          mgr.selectDevice(state.devices[0].id);
          console.log('[ASID] Auto-selected device:', state.devices[0].name);
          useUIStore.getState().setStatusMessage(
            `USB-SID-Pico detected: ${state.devices[0].name}`, false, 5000
          );
        } else if (state.devices.length === 0 && s.asidDeviceId) {
          // Device unplugged
          s.setAsidDeviceId(null);
          if (s.asidEnabled) {
            useUIStore.getState().setStatusMessage('ASID device disconnected', false, 3000);
          }
        }
      });
    })();

    return () => { unsubscribe?.(); };
  }, [asidEnabled]);

  // Settings a running engine holds a copy of (separation, headphones, interpolation, SID emulator) follow the store live.
  useEffect(() => installSettingsLiveApply(), []);
  useEffect(() => followVoiceEffects(), []);

  // Sync BLEP setting with ToneEngine
  const useBLEP = useSettingsStore(state => state.useBLEP);
  useEffect(() => {
    if (!initialized) return;

    const engine = getToneEngine();
    engine.setBlepEnabled(useBLEP);
  }, [useBLEP, initialized]);

  // Get undo/redo functions from history store
  const { canUndo, canRedo } = useHistoryStore();
  const { undoEdit, redoEdit } = useTrackerStore();

  // Undo/redo restore the step's own patterns, wherever the view is now.
  const handleUndo = useCallback(() => {
    if (canUndo()) undoEdit();
  }, [canUndo, undoEdit]);

  const handleRedo = useCallback(() => {
    if (canRedo()) redoEdit();
  }, [canRedo, redoEdit]);

  // Keyboard shortcuts (global level - only handle non-tracker keys)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in input/textarea
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Ctrl+Z: Undo
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Ctrl+Shift+Z or Ctrl+Y: Redo
      if (((e.ctrlKey || e.metaKey) && e.key === 'z' && e.shiftKey) ||
          ((e.ctrlKey || e.metaKey) && e.key === 'y')) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Ctrl+S: Save
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        void saveSong();
        return;
      }

      // Escape: Close modals (highest priority), or exit fullscreen views
      if (e.key === 'Escape') {
        e.preventDefault();
        const state = useUIStore.getState();
        if (state.modalOpen) state.closeModal();
        else if (state.showPatterns) state.togglePatterns();
        else if (state.activeView === 'vj' || state.activeView === 'drumpad') state.setActiveView('tracker');
        return;
      }

      // Shift+/: Help (? key)
      if (e.shiftKey && e.key === '?') {
        e.preventDefault();
        useUIStore.getState().openModal('help');
        return;
      }

      // Ctrl+Shift+E: Export (changed to avoid conflict with common editor shortcuts)
      if (e.ctrlKey && e.shiftKey && e.key === 'E') {
        e.preventDefault();
        useUIStore.getState().openModal('export');
        return;
      }

      // Ctrl+Shift+J: the jukebox — sweep the corpus, report faults by key.
      if (e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j')) {
        e.preventDefault();
        setJukeboxOpen((open) => !open);
        return;
      }

      // Ctrl+Shift+P: Patterns (changed to avoid conflict with browser commands)
      if (e.ctrlKey && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        useUIStore.getState().togglePatterns();
        return;
      }

      // Ctrl+Shift+A: Toggle Arrangement View
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'A') {
        e.preventDefault();
        toggleActiveView();
        return;
      }

      // Ctrl+Shift+D: Toggle DJ Mode
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'D') {
        e.preventDefault();
        const uiStore = useUIStore.getState();
        uiStore.setActiveView(uiStore.activeView === 'dj' ? 'tracker' : 'dj');
        return;
      }

      // Ctrl+Shift+T: Start guided tour
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'T') {
        e.preventDefault();
        import('@/engine/tour/TourEngine').then(({ getTourEngine }) => {
          const engine = getTourEngine();
          if (useTourStore.getState().isActive) engine.stop();
          else engine.start();
        });
        return;
      }

      // Ctrl+Shift+V: Toggle VJ View
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'V') {
        e.preventDefault();
        const uiStore = useUIStore.getState();
        uiStore.setActiveView(uiStore.activeView === 'vj' ? 'tracker' : 'vj');
        return;
      }

      // Ctrl+K: Toggle MIDI Knob Bar
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        useUIStore.getState().toggleBottomPanel('knobs');
        return;
      }

      // Ctrl+Shift+X: Master effects
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'X') {
        e.preventDefault();
        const s = useUIStore.getState();
        if (s.modalOpen === 'masterFx') { s.closeModal(); } else { s.openModal('masterFx'); }
        return;
      }

      // Ctrl+Shift+F: Instrument effects
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'F') {
        e.preventDefault();
        const s = useUIStore.getState();
        if (s.modalOpen === 'instrumentFx') { s.closeModal(); } else { s.openModal('instrumentFx'); }
        return;
      }

      // Ctrl+Shift+M: Toggle master mute
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'M') {
        e.preventDefault();
        useAudioStore.getState().toggleMasterMute();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, toggleActiveView]);

  const handleUpdateEffectParameter = (key: string, value: number | string) => {
    if (!editingEffect) return;
    // Read fresh params from store to avoid stale closure losing concurrent knob moves
    const current = useAudioStore.getState().masterEffects.find(e => e.id === editingEffect.effect.id);
    const updatedParams = { ...(current?.parameters ?? editingEffect.effect.parameters), [key]: value };
    updateMasterEffect(editingEffect.effect.id, { parameters: updatedParams });
    setEditingEffect(prev => prev ? { ...prev, effect: { ...prev.effect, parameters: updatedParams } } : null);
  };

  const handleUpdateEffectWet = (wet: number) => {
    if (!editingEffect) return;
    updateMasterEffect(editingEffect.effect.id, { wet });
    setEditingEffect(prev => prev ? { ...prev, effect: { ...prev.effect, wet } } : null);
  };

  useEffect(() => {
    // Add a one-time global interaction listener to start audio if it hasn't been started.
    // iOS Safari requires 'touchstart' — click events have a 300ms delay and may not
    // qualify as a user gesture for AudioContext.resume(). We listen for all three
    // event types to cover desktop (click/keydown) and mobile (touchstart).
    const handleFirstInteraction = async () => {
      // Remove all listeners after first interaction
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);

      // The jingle is started by closing the start dialog (closeStartDialog), not here.
      if (contextState === 'running') return;
      try {
        const engine = getToneEngine();
        await engine.init();
        setContextState(engine.getContextState() as 'suspended' | 'running' | 'closed');
      } catch (error) {
        console.error('Failed to resume audio engine:', error);
      }
    };

    window.addEventListener('click', handleFirstInteraction);
    window.addEventListener('keydown', handleFirstInteraction);
    window.addEventListener('touchstart', handleFirstInteraction);

    return () => {
      window.removeEventListener('click', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('touchstart', handleFirstInteraction);
    };
  }, [contextState, setContextState, currentVersion.buildNumber]);

  // Check if a filename is a supported tracker/module format (lazy-loaded)
  // Load song file after confirmation (uses unified file loader)
  const loadSongFile = useCallback(async (file: File) => {
    try {
      const result = await openSong({ kind: 'file', file }, { origin: 'dialog' });
      if (result.ok) {
        if (!result.notified) notify.success(result.message);
      } else {
        reportLoadFailure(result.error || `Could not load ${file.name}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[App.loadSongFile] load threw:', err);
      reportLoadFailure(`${file.name}: ${msg}`);
    }
  }, []);

  // Unified file loading handler for drag and drop (uses unified file loader)
  const handleFileDrop = useCallback(async (file: File) => {
    // In DJ mode, deck-level drop zones handle file loading — ignore here
    if (useUIStore.getState().activeView === 'dj') return;

    // Audio files get a dedicated import dialog (adds a Sampler instrument)
    if (/\.(wav|mp3|ogg|flac|aiff?|m4a|iff|8svx)$/i.test(file.name)) {
      useUIStore.getState().setPendingAudioFile(file);
      return;
    }

    // TD-3 / TB-303 pattern files get a dedicated import dialog
    if (await isTd3Drop(file)) {
      // Its X.dbi sidecar: dropped with it, else a bundled song's; the dialog's import hands them to the load.
      useUIStore.getState().setPendingCompanionFiles(await td3DropCompanions(file, useUIStore.getState().pendingCompanionFiles));
      useUIStore.getState().setPendingTD3File(file);
      return;
    }

    // .dbi instrument files get a preview dialog before being added; a TD-3 song takes it as its 303 sound
    if (/\.dbi$/i.test(file.name)) {
      try {
        const applied = await applyDbiToLoadedTd3(file);
        if (applied) { notify.success(applied); return; }
      } catch (err) {
        reportLoadFailure(err instanceof Error ? err.message : String(err));
        return;
      }
      setPendingInstrumentFile(file);
      return;
    }

    // .dbx project files get a preview dialog showing song info before replacing
    if (/\.dbx$/i.test(file.name)) {
      setPendingSongFile(file);
      return;
    }

    // GoatTracker .sng files are auto-detected by loadFile() via magic bytes
    // and bypass confirmation — they route directly to the GTUltra engine.
    // Non-GT .sng files fall through to the default tracker module path below.

    // Read any pending companion files (set by folder/multi-file drops)
    const pendingCompanions = useUIStore.getState().pendingCompanionFiles;
    let companionFiles: Map<string, ArrayBuffer> | undefined;
    // A preset file (an .sfz with its samples) takes the dropped files as they are: their paths resolve ../Samples/
    const presetCompanions = isPresetFile(file.name) && pendingCompanions.length > 0 ? pendingCompanions : undefined;
    if (presetCompanions) {
      useUIStore.getState().setPendingCompanionFiles([]);
    } else if (pendingCompanions.length > 0) {
      companionFiles = new Map();
      for (const cf of pendingCompanions) {
        // Key by the path relative to the module's dir (preserves subdirs like
        // SunTronic's instr/ or Sonix's Instruments/) — a bare cf.name would
        // collapse instr/perc1.x to perc1.x and the replayer's open would miss.
        companionFiles.set(companionRelativeName(file, cf), await cf.arrayBuffer());
      }
      useUIStore.getState().setPendingCompanionFiles([]);
    }

    try {
      // A song goes through openSong, which shows the import dialog only when
      // the file has a real choice (subsongs, a missing partner file, settings).
      if (await classifySong(file)) {
        await openUserSong(file, 'drop', companionFiles, (message) => {
          reportLoadFailure(withCompanionHint(file, companionFiles, message));
        });
        return;
      }
      const result = await loadFile(file, { companionFiles, presetCompanions });
      if (result.success === true) {
        notify.success(result.message);
      } else if (result.success === false) {
        reportLoadFailure(withCompanionHint(file, companionFiles, result.error || `Could not load ${file.name}`));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[App.handleFileDrop] load threw:', err);
      reportLoadFailure(withCompanionHint(file, companionFiles, `${file.name}: ${msg}`));
    }
  }, []);

  // Folder/multi-file drop handler — picks the module's companions from the
  // dropped files (the same resolver the MCP server and the file browser
  // use), stores them, then delegates to handleFileDrop.
  const handleFolderDrop = useCallback(async (mainFile: File, companions: File[]) => {
    const picked = isPresetFile(mainFile.name) ? companions : pickCompanionsFromDrop(mainFile, companions).files.map(p => p.file);
    useUIStore.getState().setPendingCompanionFiles(picked);
    await handleFileDrop(mainFile);
  }, [handleFileDrop]);

  // Handler to start audio context on user interaction
  const handleStartAudio = async () => {
    try {
      const engine = getToneEngine();
      await engine.init();
      setContextState(engine.getContextState() as 'suspended' | 'running' | 'closed');
      setShowWelcome(false); // Show tracker after audio starts
    } catch (error) {
      console.error('Failed to start audio context:', error);
      setInitError(error instanceof Error ? error.message : 'Unknown error');
    }
  };

  if (initError) {
    return (
      <div className="h-screen flex items-center justify-center bg-dark-bg text-text-primary">
        <div className="panel p-8 max-w-md">
          <h2 className="text-xl font-bold text-accent-error mb-4">Audio Initialization Error</h2>
          <p className="text-text-secondary mb-4">{initError}</p>
          <Button variant="primary" onClick={() => window.location.reload()}>
            Reload Application
          </Button>
        </div>
      </div>
    );
  }

  if (!initialized) {
    return <BootLook text="Initializing audio engine..." />;
  }

  // Browser compatibility check
  const unsupportedBrowser = typeof WebAssembly === 'undefined' ||
    (typeof AudioContext === 'undefined' && typeof (window as unknown as Record<string, unknown>).webkitAudioContext === 'undefined');

  if (unsupportedBrowser) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-4 bg-dark-bg text-text-primary min-h-screen">
        <div className="text-center max-w-lg">
          <h1 className="text-4xl font-bold mb-4">Unsupported Browser</h1>
          <p className="text-lg text-text-secondary mb-6">
            DEViLBOX requires WebAssembly and Web Audio API support.
          </p>
          <p className="text-sm text-text-muted">
            Please use a recent version of Chrome, Firefox, Edge, or Safari 15+.
          </p>
        </div>
      </div>
    );
  }

  // Show welcome screen if audio context hasn't been started
  if (showWelcome && contextState !== 'running') {
    return (
      <AppLayout
        onShowExport={() => openModal('export')}
        onShowHelp={() => openModal('help')}
        onShowMasterFX={() => { const s = useUIStore.getState(); if (s.modalOpen === 'masterFx') { s.closeModal(); } else { s.openModal('masterFx'); } }}
        onShowPatterns={() => togglePatterns()}
        onShowInstruments={() => openModal('instruments')}
        onLoad={() => setShowFileBrowser(true)}
        onShowDrumpads={() => openModal('drumpads')}
      >
        <div className="flex-1 flex flex-col items-center justify-center px-4">
          <div className="text-center max-w-2xl">
            {/* Logo */}
            <div className="mb-8">
              <h1 className="mb-4 flex justify-center">
                <DevilboxLogo variant="stacked" size={120} />
              </h1>
              <p className="text-lg text-text-secondary">
                TB-303 Acid Tracker with Devil Fish Mod
              </p>
            </div>

            {/* Start Button */}
            <Button
              variant="primary"
              size="lg"
              onClick={handleStartAudio}
              icon={<Zap size={20} />}
              className="shadow-glow animate-pulse-glow"
            >
              Start Audio Engine
            </Button>
            <p className="mt-3 text-sm text-text-muted">
              Press <kbd className="px-1.5 py-0.5 rounded bg-dark-bgTertiary border border-dark-border text-text-secondary font-mono text-xs">?</kbd> anytime for keyboard shortcuts and help
            </p>

            {/* Features Grid */}
            <div className="mt-12 grid grid-cols-2 gap-4 text-left">
              <div className="card p-4">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-md bg-accent-primary/20 text-accent-primary">
                    <Music size={18} />
                  </div>
                  <h3 className="font-semibold text-text-primary">22 Synth Engines</h3>
                </div>
                <p className="text-sm text-text-secondary">
                  Including authentic TB-303 with accent and slide
                </p>
              </div>

              <div className="card p-4">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-md bg-accent-secondary/20 text-accent-secondary">
                    <List size={18} />
                  </div>
                  <h3 className="font-semibold text-text-primary">Pattern Editor</h3>
                </div>
                <p className="text-sm text-text-secondary">
                  4-16 channels with FT2-style keyboard layout
                </p>
              </div>

              <div className="card p-4">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-md bg-accent-warning/20 text-accent-warning">
                    <Sliders size={18} />
                  </div>
                  <h3 className="font-semibold text-text-primary">Automation</h3>
                </div>
                <p className="text-sm text-text-secondary">
                  Real-time parameter curves for filter sweeps
                </p>
              </div>

              <div className="card p-4">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-md bg-accent-success/20 text-accent-success">
                    <Download size={18} />
                  </div>
                  <h3 className="font-semibold text-text-primary">36+ Presets</h3>
                </div>
                <p className="text-sm text-text-secondary">
                  Factory sounds for instant acid basslines
                </p>
              </div>
            </div>

            {/* Keyboard hint */}
            <p className="mt-8 text-sm text-text-muted">
              Press <kbd className="px-2 py-0.5 rounded bg-dark-bgTertiary border border-dark-border text-text-secondary">?</kbd> anytime for help
            </p>
          </div>
        </div>
      </AppLayout>
    );
  }

  // Show main tracker interface
  return (
    <GlobalDragDropHandler onFileLoaded={handleFileDrop} onFolderLoaded={handleFolderDrop} onStandaloneInstruments={addSonixInstruments}>
      <AppLayout
        onShowExport={() => openModal('export')}
        onShowHelp={() => openModal('help')}
        onShowMasterFX={() => { const s = useUIStore.getState(); if (s.modalOpen === 'masterFx') { s.closeModal(); } else { s.openModal('masterFx'); } }}
        onShowPatterns={() => togglePatterns()}
        onShowInstruments={() => openModal('instruments')}
        onLoad={() => setShowFileBrowser(true)}
        onShowDrumpads={() => openModal('drumpads')}
        onShowSettings={() => openModal('settings')}
        onShowAuth={() => openModal('auth')}
      >
        <div className="flex flex-col flex-1 min-h-0 min-w-0 overflow-y-hidden">
        {/* Top: Main workspace */}
        <div className="flex flex-1 min-h-0 min-w-0 overflow-y-hidden">
          {/* Left side - Pattern Editor or Arrangement View */}
          <div className="flex flex-col min-h-0 min-w-0 flex-1">
            {view === 'tracker' && (
              <div className="flex-1 min-h-0 min-w-0 flex flex-row">
                {/* The jukebox sits BESIDE the pattern editor, never over it.
                    The faults it hunts are all about the grid — empty, frozen,
                    drifting — so the grid has to stay on screen while the list
                    is being driven. */}
                {jukeboxOpen && <JukeboxPanel onClose={() => setJukeboxOpen(false)} />}
                {/* Pattern Editor */}
                <div className="flex-1 min-h-0 min-w-0 flex flex-col">
                  <DockHost view="tracker">
                  <TrackerView
                    onShowPatterns={() => togglePatterns()}
                    onShowExport={() => openModal('export')}
                    onShowHelp={(tab) => openModal('help', { initialTab: tab || 'shortcuts' })}
                    onShowMasterFX={() => { const s = useUIStore.getState(); if (s.modalOpen === 'masterFx') { s.closeModal(); } else { s.openModal('masterFx'); } }}
                    onShowInstruments={() => openModal('instruments')}
                    onShowDrumpads={() => openModal('drumpads')}
                    showPatterns={showPatterns}
                    showMasterFX={modalOpen === 'masterFx'}
                  />
                  </DockHost>
                </div>
              </div>
            )}

            {(view === 'dj' || djModeActive) && (
              <DJErrorBoundary viewName="DJ">
                <Suspense fallback={<div className="flex-1 flex items-center justify-center text-text-muted">Loading DJ mode...</div>}>
                  <div style={{ display: view === 'dj' ? 'contents' : 'none' }}>
                    {/* Kept mounted while DJ mode plays behind another view; its
                        picture loops stop while it is off screen (useFrameGate). */}
                    <ViewActiveContext.Provider value={view === 'dj'}>
                      <DockHost view="dj"><DJView /></DockHost>
                    </ViewActiveContext.Provider>
                  </div>
                </Suspense>
              </DJErrorBoundary>
            )}

            {view === 'vj' && (
              <DJErrorBoundary viewName="VJ">
                <Suspense fallback={<div className="flex-1 flex items-center justify-center text-text-muted bg-black">Loading VJ...</div>}>
                  <DockHost view="vj"><VJView /></DockHost>
                </Suspense>
              </DJErrorBoundary>
            )}

            {view === 'launcher' && (
              <DJErrorBoundary viewName="Clip Launcher">
                <Suspense fallback={<div className="flex-1 flex items-center justify-center text-text-muted">Loading clip launcher...</div>}>
                  <ClipLauncherView />
                </Suspense>
              </DJErrorBoundary>
            )}

            {view === 'drumpad' && (
              <DJErrorBoundary viewName="DrumPad">
                <Suspense fallback={<div className="flex-1 flex items-center justify-center text-text-muted">Loading drum pads...</div>}>
                  <DockHost view="drumpad"><DrumPadManager /></DockHost>
                </Suspense>
              </DJErrorBoundary>
            )}

            {/* Phone: the Instruments page, a view of its own in the page's flow */}
            {view === 'instruments' && (
              <Suspense fallback={null}>
                <EditInstrumentModal isOpen={true} onClose={leaveInstrumentsPage} />
              </Suspense>
            )}

            {/* X/Y effect pad: one bar under the view; it shows nothing until opened from the navigation */}
            {(view === 'tracker' || view === 'launcher' || view === 'dj') && <XyPadBar />}

          </div>

        </div>

        {/* Global Status Bar (includes MIDI Knob Bar) — hidden in VJ view */}
        {view !== 'vj' && view !== 'instruments' && (
          <StatusBar />
        )}
      </div>

      {/* Modals */}
      <Suspense fallback={null}>
        {modalOpen === 'log-viewer' && <LogViewerModal isOpen={true} onClose={closeModal} />}
        {modalOpen === 'register-view' && <RegisterViewModal isOpen={true} onClose={closeModal} />}
        {modalOpen === 'moduleInfo' && <ModuleInfoModal isOpen={true} onClose={closeModal} />}
        {modalOpen === 'songMetadata' && <SongMetadataModal isOpen={true} onClose={closeModal} />}
        {modalOpen === 'settings' && <SettingsModal onClose={closeModal} />}
        {modalOpen === 'help' && <HelpModal isOpen={true} onClose={closeModal} initialTab={(modalData?.initialTab as any) || 'shortcuts'} />}
        {modalOpen === 'export' && <ExportDialog isOpen={true} onClose={closeModal} />}
        {modalOpen === 'instruments' && <EditInstrumentModal isOpen={true} onClose={closeModal} />}
        {modalOpen === 'masterFx' && <EffectsEditor isOpen={true} onClose={closeModal} />}
        {modalOpen === 'instrumentFx' && <InstrumentEffectsModal isOpen={true} onClose={closeModal} />}
        {showTD3Pattern && <TD3PatternDialog isOpen={showTD3Pattern} onClose={closePatternDialog} />}
        {modalOpen === 'drumpads' && <DrumPadManager onClose={closeModal} />}
        <PendingAudioImportHost />
        {modalOpen === 'revisions' && <RevisionBrowserDialog isOpen={true} onClose={closeModal} />}
        {showFileBrowser && (
          <FileBrowser
            isOpen={showFileBrowser}
            onClose={() => setShowFileBrowser(false)}
            mode="load"
            onLoad={async (data: any, filename: string) => {
              setShowFileBrowser(false);
              // .dbx project files (JSON format) - validate and load via unified loader
              try {
                const file = new File([JSON.stringify(data)], filename, { type: 'application/json' });
                const result = await loadFile(file);
                if (result.success === true) {
                  notify.success(result.message);
                } else if (result.success === false) {
                  reportLoadFailure(result.error || 'Could not load project');
                }
              } catch (error) {
                console.error('Failed to load project:', error);
                reportLoadFailure('Failed to load project');
              }
            }}
            onLoadTrackerModule={async (buffer: ArrayBuffer, filename: string, companionFiles?: Map<string, ArrayBuffer>, sourceKey?: string) => {
              setShowFileBrowser(false);
              await openUserSong(new File([buffer], filename), 'filebrowser', companionFiles, (message) => {
                // The actual reason (UADE dispatch error, missing companion, parser
                // throw) so a companion 404 is told apart from a parse crash.
                reportLoadFailure(message.startsWith(filename) ? message : `${filename}: ${message}`);
              }, sourceKey);
            }}
          />
        )}
        {showSamplePackModal && <SamplePackBrowser onClose={() => setShowSamplePackModal(false)} />}
        {modalOpen === 'tips' && (
          <TipOfTheDay
            isOpen={true}
            onClose={closeStartDialog}
            initialTab={(modalData?.initialTab as 'tips' | 'changelog') || 'tips'}
          />
        )}

        {/* Effect Parameter Editor Modal */}
        {editingEffect && (
          <div className="dialog-screen fixed inset-0 bg-black/50 flex items-center justify-center z-50 animate-fade-in">
            <div className="max-w-md w-full mx-4 animate-slide-in-up">
              <EffectParameterEditor
                effect={editingEffect.effect}
                onUpdateParameter={handleUpdateEffectParameter}
                onUpdateWet={handleUpdateEffectWet}
                onClose={() => setEditingEffect(null)}
              />
            </div>
          </div>
        )}

        {/* .dbx project preview dialog */}
        <ImportDBXDialog
          isOpen={pendingSongFile !== null}
          file={pendingSongFile}
          onCancel={() => setPendingSongFile(null)}
          onConfirm={async () => {
            if (pendingSongFile) await loadSongFile(pendingSongFile);
            setPendingSongFile(null);
          }}
        />

        {/* .dbi instrument preview dialog */}
        <ImportInstrumentDialog
          isOpen={pendingInstrumentFile !== null}
          file={pendingInstrumentFile}
          onCancel={() => setPendingInstrumentFile(null)}
          onConfirm={async () => {
            if (pendingInstrumentFile) await loadFile(pendingInstrumentFile);
            setPendingInstrumentFile(null);
          }}
        />

        {/* TD-3 pattern import dialog (replace/append choice) */}
        <ImportTD3Dialog
          isOpen={!!pendingTD3File}
          onClose={() => { useUIStore.getState().setPendingTD3File(null); useUIStore.getState().setPendingCompanionFiles([]); }}
          initialFile={pendingTD3File}
          onImport={async (file, replacePatterns) => {
            useUIStore.getState().setPendingTD3File(null);
            // Files dropped with the .seq (its .dbi sidecar) wait in the store while the dialog asks.
            const dropped = useUIStore.getState().pendingCompanionFiles;
            useUIStore.getState().setPendingCompanionFiles([]);
            const companionFiles = dropped.length > 0
              ? new Map(await Promise.all(dropped.map(async (cf) => [companionRelativeName(file, cf), await cf.arrayBuffer()] as const)))
              : undefined;
            const result = await loadFile(file, { replacePatterns, companionFiles });
            if (result.success === true) notify.success(result.message);
            else if (result.success === false) reportLoadFailure(result.error || 'Could not load file');
          }}
        />
      </Suspense>

      {/* Popped-out Instrument Editor (rendered outside layout) */}
      {instrumentEditorPoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('instrument-editor', false)}
            title="DEViLBOX — Instrument Editor"
            width={1000}
            height={800}
          >
            <InstrumentEditorPopout />
          </PopOutWindow>
        </Suspense>
      )}

      {/* Popped-out Hardware UI (compact canvas-only window) */}
      {hardwareUiPoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('hardware-ui', false)}
            title="DEViLBOX — Hardware UI"
            width={900}
            height={750}
          >
            <HardwareUIPopout />
          </PopOutWindow>
        </Suspense>
      )}

      {/* Popped-out Master Effects */}
      {masterEffectsPoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('master-effects', false)}
            title="DEViLBOX — Master Effects"
            width={1000}
            height={800}
          >
            <EffectsEditor isOpen={true} onClose={() => setPanelPoppedOut('master-effects', false)} />
          </PopOutWindow>
        </Suspense>
      )}

      {/* Popped-out Instrument Effects */}
      {instrumentEffectsPoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('instrument-effects', false)}
            title="DEViLBOX — Instrument Effects"
            width={1000}
            height={800}
          >
            <InstrumentEffectsModal isOpen={true} onClose={() => setPanelPoppedOut('instrument-effects', false)} />
          </PopOutWindow>
        </Suspense>
      )}

      {/* Popped-out Oscilloscope/Visualizer */}
      {oscilloscopePoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('visualizer', false)}
            title="DEViLBOX — Visualizer"
            width={800}
            height={500}
          >
            <OscilloscopePopout />
          </PopOutWindow>
        </Suspense>
      )}

      {/* Popped-out VJ View */}
      {vjPoppedOut && (
        <Suspense fallback={null}>
          <PopOutWindow
            isOpen={true}
            onClose={() => setPanelPoppedOut('vj-output', false)}
            title="DEViLBOX — VJ"
            width={1280}
            height={720}
          >
            <DJErrorBoundary viewName="VJ">
              <div className="h-screen w-screen bg-black">
                <VJView isPopout />
              </div>
            </DJErrorBoundary>
          </PopOutWindow>
        </Suspense>
      )}

      {/* Peer mouse cursor — fixed overlay covering entire UI, visible when in shared collab mode */}
      <PeerMouseCursor />

      {/* Floating video chat window — visible when collaboration is connected */}
      <PeerVideoWindow />

      {/* Toast Notifications */}
      <ToastNotification />
      <SharePrompt />
      <ShareReview />

      {/* Synth Error Dialog - Shows when synth initialization fails */}
      <SynthErrorDialog />

      {/* Asks before a plugin from another server is loaded */}
      <PluginPermissionDialog />

      {/* USB-SID-Pico Setup Wizard */}
      <USBSIDWizard />

      {/* MIDI Controller Setup Wizard */}
      <MIDIControllerWizard />

      {/* MIDI Controller Mapper */}
      <MIDIMapperModal />

      {/* NKS Performance Setup Wizard */}
      <NKSSetupWizard />

      {/* NKS Library Browser modal */}
      <NKSLibraryModal />

      {/* ROM Upload Dialog - Shows when ROM-dependent synths can't auto-load ROMs */}
      <RomUploadDialog />

      {/* Modland contribution modal */}
      <ModlandContributionWrapper />

      {/* Dev server down banner */}
      {isDevServerDown && <DevServerDownBanner />}

      {/* Update Notification */}
      {updateAvailable && !updateDismissed && (
        <UpdateNotification
          onRefresh={refresh}
          onDismiss={() => setUpdateDismissed(true)}
          currentVersion={currentVersion.buildNumber}
          latestVersion={latestVersion?.buildNumber || 'unknown'}
        />
      )}

      {/* Auth Modal */}
      {modalOpen === 'auth' && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={true}
            onClose={closeModal}
          />
        </Suspense>
      )}

      {/* KK DAW Surface — Komplete Kontrol keyboard display/transport integration */}
      <KKDawProvider />

      {/* DOM Expose Overlay — view switcher (Mission Control style) */}
      <ExposeOverlay />

      {/* Global confirmation dialog — triggered by showConfirm() from any store */}
      <GlobalConfirmDialog />

      {/* Guided Tour overlay — subtitles + controls */}
      <TourOverlay />
      <TutorialPanel />
    </AppLayout>
    </GlobalDragDropHandler>
  );
}

export default AppRouter;
