// src/hooks/dialogs/useSettingsDialog.ts
/**
 * useSettingsDialog — Logic hook for SettingsModal.
 *
 * The dialog keeps only its markup; all store subscriptions, local state,
 * effects and handlers live here.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useUIStore } from '@stores/useUIStore';
import { formatThemeChoice, useThemeStore } from '@stores/useThemeStore';
import { activeFormatThemeKey, formatThemeRegistry } from '@stores/formatTheme';
import { showSilverLight, silverLightOf, SILVER_LIGHTS, SILVER_LIGHT_LABELS, SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useKeyboardStore } from '@stores/useKeyboardStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useAudioStore } from '@stores/useAudioStore';
import { useDJStore } from '@stores/useDJStore';
import { useModlandContributionModal } from '@stores/useModlandContributionModal';
import { BG_MODES, getBgModeLabel } from '@/components/tracker/TrackerVisualBackground';
import { getASIDDeviceManager, isASIDSupported } from '@lib/sid/ASIDDeviceManager';
import { getSIDHardwareManager } from '@lib/sid/SIDHardwareManager';

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * The Theme select's entries: every app theme, then each Silver 303 light as its own theme.
 * A Silver entry's value is `silver-mock-<light>`; the colour night's stored id adds a lamp colour, so the
 * picker value is rebuilt from the light (themePickerValue) and stored ids need no migration.
 */
export const themePickerOptions = (appThemes: readonly { id: string; name: string }[]): { value: string; label: string }[] => [
  ...appThemes.map((theme) => ({ value: theme.id, label: theme.name })),
  ...SILVER_LIGHTS.map((light) => ({ value: `${SILVER_THEME_ID}${light}`, label: `Silver 303 ${SILVER_LIGHT_LABELS[light]}` })),
];
export const themePickerValue = (s: { currentThemeId: string; previousThemeId: string; hardcoreMode: boolean }): string => {
  const light = silverLightOf(s.currentThemeId);
  if (light) return `${SILVER_THEME_ID}${light}`;
  return s.hardcoreMode ? s.previousThemeId : s.currentThemeId;
};
/** The Format theme select: follow the song (naming its theme), off, or one format's theme for every song. */
export const formatThemeOptions = (songKey: string | undefined): { value: string; label: string }[] => [
  { value: 'song', label: songKey ? `Follow the song (${songKey})` : 'Follow the song' },
  { value: 'off', label: 'Off' },
  ...Object.keys(formatThemeRegistry.formats).sort().map((key) => ({ value: key, label: key })),
];

export type SettingsTab = 'general' | 'appearance' | 'audio' | 'recording' | 'input' | 'midi' | 'sid' | 'engines' | 'ai' | 'about';

// ─── Constants (exported, not in hook return) ────────────────────────────────

export const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'general', label: 'General' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'audio', label: 'Audio' },
  { id: 'recording', label: 'Recording' },
  { id: 'input', label: 'Input' },
  { id: 'midi', label: 'MIDI' },
  { id: 'sid', label: 'SID' },
  { id: 'engines', label: 'Playback Engines' },
  { id: 'ai', label: 'AI Help' },
  { id: 'about', label: 'About' },
];

export const KEYBOARD_SCHEMES = [
  { id: 'fasttracker2', name: 'FastTracker 2', description: 'Classic FT2 layout (DOS/PC) - from ft2-clone source' },
  { id: 'impulse-tracker', name: 'Impulse Tracker', description: 'IT/Schism Tracker style - from schismtracker source' },
  { id: 'protracker', name: 'ProTracker', description: 'Amiga MOD tracker layout - from pt2-clone source' },
  { id: 'octamed', name: 'OctaMED SoundStudio', description: 'Amiga OctaMED layout - from official documentation' },
  { id: 'renoise', name: 'Renoise', description: 'Modern DAW/tracker layout - from official documentation' },
  { id: 'openmpt', name: 'OpenMPT', description: 'ModPlug Tracker layout - from official wiki documentation' },
  { id: 'custom', name: 'Custom', description: 'Your own key bindings — start from any scheme and customize' },
];

export const NUMBER_FORMAT_OPTIONS = [
  { value: 'hex', label: 'Hexadecimal' },
  { value: 'dec', label: 'Decimal' },
];

export const EDIT_MODE_OPTIONS = [
  { value: 'overwrite', label: 'Overwrite' },
  { value: 'insert', label: 'Insert (Shift Rows)' },
];

export const QUANT_RES_OPTIONS = [
  { value: '1', label: '1 row' },
  { value: '2', label: '2 rows' },
  { value: '4', label: '4 rows (1/4)' },
  { value: '8', label: '8 rows (1/2)' },
  { value: '16', label: '16 rows (1 beat)' },
];

export const PLATFORM_OPTIONS = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'mac', label: 'Mac (Cmd)' },
  { value: 'pc', label: 'PC (Ctrl)' },
];

export const STEREO_MODE_OPTIONS = [
  { value: 'pt2', label: 'PT2-Clone' },
  { value: 'modplug', label: 'ModPlug' },
];

export const VU_MODE_OPTIONS = [
  { value: 'trigger', label: 'Trigger' },
  { value: 'realtime', label: 'Realtime' },
];

// ─── Helper (not exported — internal to hook) ────────────────────────────────


// ─── Hook ────────────────────────────────────────────────────────────────────

interface UseSettingsDialogOptions {
  isOpen: boolean;
}

export function useSettingsDialog({ isOpen }: UseSettingsDialogOptions) {
  // ── Tab state ────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // ── Store: useUIStore ────────────────────────────────────────────────────
  const useHexNumbers = useUIStore((s) => s.useHexNumbers);
  const setUseHexNumbers = useUIStore((s) => s.setUseHexNumbers);
  const blankEmptyCells = useUIStore((s) => s.blankEmptyCells);
  const setBlankEmptyCells = useUIStore((s) => s.setBlankEmptyCells);
  const knobPanelCollapsed = useUIStore((s) => s.knobPanelCollapsed);
  const setKnobPanelCollapsed = useUIStore((s) => s.setKnobPanelCollapsed);
  const scratchEnabled = useUIStore((s) => s.scratchEnabled);
  const setScratchEnabled = useUIStore((s) => s.setScratchEnabled);
  const scratchAcceleration = useUIStore((s) => s.scratchAcceleration);
  const setScratchAcceleration = useUIStore((s) => s.setScratchAcceleration);
  const platterMass = useUIStore((s) => s.platterMass);
  const setPlatterMass = useUIStore((s) => s.setPlatterMass);
  const jogWheelSensitivity = useDJStore((s) => s.jogWheelSensitivity);
  const setJogWheelSensitivity = useDJStore((s) => s.setJogWheelSensitivity);

  // ── Store: useThemeStore ─────────────────────────────────────────────────
  const currentThemeId = useThemeStore((s) => s.currentThemeId);
  const setTheme = useThemeStore((s) => s.setTheme);
  const customThemeColors = useThemeStore((s) => s.customThemeColors);
  const copyThemeToCustom = useThemeStore((s) => s.copyThemeToCustom);
  const setCustomColor = useThemeStore((s) => s.setCustomColor);
  const resetCustomTheme = useThemeStore((s) => s.resetCustomTheme);
  const hardcoreMode = useThemeStore((s) => s.hardcoreMode);
  const setHardcoreMode = useThemeStore((s) => s.setHardcoreMode);
  const hardcoreSkinId = useThemeStore((s) => s.hardcoreSkinId);
  const setHardcoreSkin = useThemeStore((s) => s.setHardcoreSkin);
  const previousThemeId = useThemeStore((s) => s.previousThemeId);
  const silverWornFinish = useThemeStore((s) => s.silverWornFinish);
  const setSilverWornFinish = useThemeStore((s) => s.setSilverWornFinish);
  // Each Silver 303 light is its own Theme entry; it replaces the theme, never layers on it.
  const silverLight = silverLightOf(currentThemeId);
  const pickTheme = (id: string) => {
    const light = silverLightOf(id);
    if (light) void showSilverLight(light);
    else setTheme(id);
  };
  const formatTheme = useThemeStore(formatThemeChoice);
  const songFormatThemeKey = useThemeStore((s) => activeFormatThemeKey(s.songFormatKeys));
  const pickFormatTheme = (choice: string) => {
    const store = useThemeStore.getState();
    // A silver look never carries a format theme, so a named one replaces it.
    if (silverLight && choice !== 'song' && choice !== 'off') store.setTheme(store.previousThemeId);
    store.setFormatThemeChoice(choice);
  };

  // ── Store: useSettingsStore ──────────────────────────────────────────────
  const welcomeJingleEnabled = useSettingsStore((s) => s.welcomeJingleEnabled);
  const setWelcomeJingleEnabled = useSettingsStore((s) => s.setWelcomeJingleEnabled);
  const welcomeDialogEnabled = useSettingsStore((s) => s.welcomeDialogEnabled);
  const setWelcomeDialogEnabled = useSettingsStore((s) => s.setWelcomeDialogEnabled);
  const autoAdvanceSubsongs = useSettingsStore((s) => s.autoAdvanceSubsongs);
  const setAutoAdvanceSubsongs = useSettingsStore((s) => s.setAutoAdvanceSubsongs);
  const masterTuning = useSettingsStore((s) => s.masterTuning);
  const setMasterTuning = useSettingsStore((s) => s.setMasterTuning);
  const linearInterpolation = useSettingsStore((s) => s.linearInterpolation);
  const setLinearInterpolation = useSettingsStore((s) => s.setLinearInterpolation);
  const useBLEP = useSettingsStore((s) => s.useBLEP);
  const setUseBLEP = useSettingsStore((s) => s.setUseBLEP);
  const stereoSeparation = useSettingsStore((s) => s.stereoSeparation);
  const setStereoSeparation = useSettingsStore((s) => s.setStereoSeparation);
  const stereoSeparationMode = useSettingsStore((s) => s.stereoSeparationMode);
  const setStereoSeparationMode = useSettingsStore((s) => s.setStereoSeparationMode);
  const modplugSeparation = useSettingsStore((s) => s.modplugSeparation);
  const setModplugSeparation = useSettingsStore((s) => s.setModplugSeparation);
  const headphonesMode = useSettingsStore((s) => s.headphonesMode);
  const setHeadphonesMode = useSettingsStore((s) => s.setHeadphonesMode);
  const midiPolyphonic = useSettingsStore((s) => s.midiPolyphonic);
  const setMidiPolyphonic = useSettingsStore((s) => s.setMidiPolyphonic);
  const vuMeterMode = useSettingsStore((s) => s.vuMeterMode);
  const setVuMeterMode = useSettingsStore((s) => s.setVuMeterMode);
  const vuMeterStyle = useSettingsStore((s) => s.vuMeterStyle);
  const setVuMeterStyle = useSettingsStore((s) => s.setVuMeterStyle);
  const vuMeterSwing = useSettingsStore((s) => s.vuMeterSwing);
  const setVuMeterSwing = useSettingsStore((s) => s.setVuMeterSwing);
  const vuMeterMirror = useSettingsStore((s) => s.vuMeterMirror);
  const setVuMeterMirror = useSettingsStore((s) => s.setVuMeterMirror);
  const trackerVisualBg = useSettingsStore((s) => s.trackerVisualBg);
  const fitAllChannelsTracker = useSettingsStore((s) => s.fitAllChannelsTracker);
  const fitAllChannelsDeck = useSettingsStore((s) => s.fitAllChannelsDeck);
  const setTrackerVisualBg = useSettingsStore((s) => s.setTrackerVisualBg);
  const setFitAllChannelsTracker = useSettingsStore((s) => s.setFitAllChannelsTracker);
  const setFitAllChannelsDeck = useSettingsStore((s) => s.setFitAllChannelsDeck);
  const showUnusedChannels = useSettingsStore((s) => s.showUnusedChannels);
  const setShowUnusedChannels = useSettingsStore((s) => s.setShowUnusedChannels);
  const effectColumnsAtCursorOnly = useSettingsStore((s) => s.effectColumnsAtCursorOnly);
  const setEffectColumnsAtCursorOnly = useSettingsStore((s) => s.setEffectColumnsAtCursorOnly);
  const trackerVisualMode = useSettingsStore((s) => s.trackerVisualMode);
  const setTrackerVisualMode = useSettingsStore((s) => s.setTrackerVisualMode);
  const channelColorBlend = useSettingsStore((s) => s.channelColorBlend);
  const setChannelColorBlend = useSettingsStore((s) => s.setChannelColorBlend);
  const instrumentColors = useSettingsStore((s) => s.instrumentColors);
  const setInstrumentColors = useSettingsStore((s) => s.setInstrumentColors);
  const instrumentColorMode = useSettingsStore((s) => s.instrumentColorMode);
  const setInstrumentColorMode = useSettingsStore((s) => s.setInstrumentColorMode);
  const channelRoleColors = useSettingsStore((s) => s.channelRoleColors);
  const setChannelRoleColors = useSettingsStore((s) => s.setChannelRoleColors);
  const channelColorAccents = useSettingsStore((s) => s.channelColorAccents);
  const setChannelColorAccents = useSettingsStore((s) => s.setChannelColorAccents);
  const patternEdgeFade = useSettingsStore((s) => s.patternEdgeFade);
  const setPatternEdgeFade = useSettingsStore((s) => s.setPatternEdgeFade);
  const patternEdgeFadeAmount = useSettingsStore((s) => s.patternEdgeFadeAmount);
  const setPatternEdgeFadeAmount = useSettingsStore((s) => s.setPatternEdgeFadeAmount);
  const sidEngine = useSettingsStore((s) => s.sidEngine);
  const setSidEngine = useSettingsStore((s) => s.setSidEngine);
  const asidEnabled = useSettingsStore((s) => s.asidEnabled);
  const setAsidEnabled = useSettingsStore((s) => s.setAsidEnabled);
  const asidDeviceId = useSettingsStore((s) => s.asidDeviceId);
  const setAsidDeviceId = useSettingsStore((s) => s.setAsidDeviceId);
  const sidHardwareMode = useSettingsStore((s) => s.sidHardwareMode);
  const setSidHardwareMode = useSettingsStore((s) => s.setSidHardwareMode);
  const webusbClockRate = useSettingsStore((s) => s.webusbClockRate);
  const setWebusbClockRate = useSettingsStore((s) => s.setWebusbClockRate);

  // ── Store: useAudioStore ─────────────────────────────────────────────────
  const sampleBusGain = useAudioStore((s) => s.sampleBusGain);
  const setSampleBusGain = useAudioStore((s) => s.setSampleBusGain);
  const synthBusGain = useAudioStore((s) => s.synthBusGain);
  const setSynthBusGain = useAudioStore((s) => s.setSynthBusGain);
  const autoGain = useAudioStore((s) => s.autoGain);
  const setAutoGain = useAudioStore((s) => s.setAutoGain);

  // ── Store: useEditorStore ────────────────────────────────────────────────
  const editStep = useEditorStore((s) => s.editStep);
  const setEditStep = useEditorStore((s) => s.setEditStep);
  const insertMode = useEditorStore((s) => s.insertMode);
  const toggleInsertMode = useEditorStore((s) => s.toggleInsertMode);
  const recQuantEnabled = useEditorStore((s) => s.recQuantEnabled);
  const setRecQuantEnabled = useEditorStore((s) => s.setRecQuantEnabled);
  const recQuantRes = useEditorStore((s) => s.recQuantRes);
  const setRecQuantRes = useEditorStore((s) => s.setRecQuantRes);
  const recReleaseEnabled = useEditorStore((s) => s.recReleaseEnabled);
  const setRecReleaseEnabled = useEditorStore((s) => s.setRecReleaseEnabled);
  const showGhostPatterns = useSettingsStore((s) => s.showGhostPatterns);
  const setShowGhostPatterns = useSettingsStore((s) => s.setShowGhostPatterns);
  const showPartColors = useSettingsStore((s) => s.showPartColors);
  const setShowPartColors = useSettingsStore((s) => s.setShowPartColors);

  // ── Store: useTransportStore ─────────────────────────────────────────────
  const smoothScrolling = useSettingsStore((s) => s.smoothScrolling);
  const setSmoothScrolling = useSettingsStore((s) => s.setSmoothScrolling);

  // ── Store: useKeyboardStore ──────────────────────────────────────────────
  const activeScheme = useKeyboardStore((s) => s.activeScheme);
  const setActiveScheme = useKeyboardStore((s) => s.setActiveScheme);
  const platformOverride = useKeyboardStore((s) => s.platformOverride);
  const editBehaviour = useKeyboardStore((s) => s.editBehaviour);
  const setEditBehaviour = useKeyboardStore((s) => s.setEditBehaviour);
  const useGlobalSchemeFor = useKeyboardStore((s) => s.useGlobalSchemeFor);
  const setUseGlobalSchemeFor = useKeyboardStore((s) => s.setUseGlobalSchemeFor);
  const setPlatformOverride = useKeyboardStore((s) => s.setPlatformOverride);

  // ── Store: useModlandContributionModal ───────────────────────────────────
  const clearDismissedHashes = useModlandContributionModal((s) => s.clearDismissedHashes);

  // ── Local state ──────────────────────────────────────────────────────────
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [asidDevices, setAsidDevices] = useState<Array<{ id: string; name: string }>>([]);
  const [asidSupported, setAsidSupported] = useState(false);
  const [webusbSupported] = useState(() => typeof navigator !== 'undefined' && 'usb' in navigator);
  const [webusbConnected, setWebusbConnected] = useState(false);
  const [webusbDeviceName, setWebusbDeviceName] = useState<string | null>(null);
  const [webusbFirmware, setWebusbFirmware] = useState<string | null>(null);
  const [webusbChips, setWebusbChips] = useState<Array<{ slot: number; detected: boolean; type?: string }> | null>(null);

  // Keep WebUSB state setters available for callers that extend the hook's returned value
  // (they are not returned directly but can be destructured by dialogs as needed)

  // ── Effects (gated by isOpen — the modal stays mounted while closed) ─────
  useEffect(() => {
    if (!isOpen) return;
    const handleFSChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFSChange);
    return () => document.removeEventListener('fullscreenchange', handleFSChange);
  }, [isOpen]);

  // The board counts as connected whoever has it open: our driver, or USBSID-Player during a .sid
  useEffect(() => {
    if (!isOpen) return;
    const manager = getSIDHardwareManager();
    const show = (status: ReturnType<typeof manager.getStatus>) => {
      setWebusbConnected(status.mode === 'webusb' && (status.connected || status.heldByPlayer));
      setWebusbDeviceName(status.deviceName);
    };
    show(manager.getStatus());
    const stop = manager.onStatusChange(show);
    return () => { stop(); };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setAsidSupported(isASIDSupported());
    if (isASIDSupported()) {
      const manager = getASIDDeviceManager();
      manager.init().then(() => {
        setAsidDevices(manager.getDevices().map((d) => ({ id: d.id, name: d.name })));
      });
      const unsubscribe = manager.onStateChange((state) => {
        setAsidDevices(state.devices.map((d) => ({ id: d.id, name: d.name })));
      });
      return unsubscribe;
    }
  }, [isOpen]);

  // ── Handlers ─────────────────────────────────────────────────────────────

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.error('Failed to toggle fullscreen:', err);
    }
  }, []);

  // The store is the one source; settingsLiveApply pushes these into the tracker replayer and the DJ decks.
  const setStereoMode = setStereoSeparationMode;
  const setStereoSeparationValue = setStereoSeparation;
  const setModplugSeparationValue = setModplugSeparation;

  const handleClearState = useCallback(() => {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .then(() => caches.keys())
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => {
        localStorage.clear();
        return indexedDB.databases();
      })
      .then((dbs) => Promise.all(dbs.map((db) => indexedDB.deleteDatabase(db.name!))))
      .then(() => location.reload());
  }, []);

  // ── Computed values ──────────────────────────────────────────────────────

  const visualModeOptions = useMemo(
    () => BG_MODES.map((bg, i) => ({ value: String(i), label: getBgModeLabel(bg) })),
    [],
  );

  const asidDeviceOptions = useMemo(
    () =>
      asidDevices.length === 0
        ? [{ value: '', label: 'No ASID devices found' }]
        : [{ value: '', label: 'Select a device...' }, ...asidDevices.map((d) => ({ value: d.id, label: d.name }))],
    [asidDevices],
  );

  // ── Return ───────────────────────────────────────────────────────────────

  return {
    // Tab
    activeTab, setActiveTab,
    // UI store
    useHexNumbers, setUseHexNumbers, blankEmptyCells, setBlankEmptyCells,
    knobPanelCollapsed, setKnobPanelCollapsed,
    scratchEnabled, setScratchEnabled, scratchAcceleration, setScratchAcceleration,
    platterMass, setPlatterMass,
    jogWheelSensitivity, setJogWheelSensitivity,
    // Theme store
    currentThemeId, setTheme, customThemeColors, copyThemeToCustom,
    hardcoreMode, setHardcoreMode, hardcoreSkinId, setHardcoreSkin, previousThemeId,
    silverWornFinish, setSilverWornFinish,
    silverLight, pickTheme, formatTheme, songFormatThemeKey, pickFormatTheme,
    setCustomColor, resetCustomTheme,
    // Settings store
    welcomeJingleEnabled, setWelcomeJingleEnabled,
    welcomeDialogEnabled, setWelcomeDialogEnabled,
    autoAdvanceSubsongs, setAutoAdvanceSubsongs,
    masterTuning, setMasterTuning,
    linearInterpolation, setLinearInterpolation,
    useBLEP, setUseBLEP, stereoSeparation, stereoSeparationMode, modplugSeparation,
    headphonesMode, setHeadphonesMode,
    midiPolyphonic, setMidiPolyphonic,
    vuMeterMode, setVuMeterMode, vuMeterStyle, setVuMeterStyle,
    vuMeterSwing, setVuMeterSwing, vuMeterMirror, setVuMeterMirror,
    trackerVisualBg, setTrackerVisualBg, trackerVisualMode, setTrackerVisualMode,
    fitAllChannelsTracker, setFitAllChannelsTracker, fitAllChannelsDeck, setFitAllChannelsDeck,
    showUnusedChannels, setShowUnusedChannels, effectColumnsAtCursorOnly, setEffectColumnsAtCursorOnly,
    channelColorBlend, setChannelColorBlend, instrumentColors, setInstrumentColors,
    instrumentColorMode, setInstrumentColorMode,
    channelRoleColors, setChannelRoleColors,
    channelColorAccents, setChannelColorAccents,
    patternEdgeFade, setPatternEdgeFade, patternEdgeFadeAmount, setPatternEdgeFadeAmount,
    sidEngine, setSidEngine,
    asidEnabled, setAsidEnabled, asidDeviceId, setAsidDeviceId,
    sidHardwareMode, setSidHardwareMode,
    webusbClockRate, setWebusbClockRate,
    // Audio store
    sampleBusGain, setSampleBusGain, synthBusGain, setSynthBusGain, autoGain, setAutoGain,
    // Editor store
    editStep, setEditStep, insertMode, toggleInsertMode,
    recQuantEnabled, setRecQuantEnabled, recQuantRes, setRecQuantRes,
    showGhostPatterns, setShowGhostPatterns, showPartColors, setShowPartColors, smoothScrolling, setSmoothScrolling,
    recReleaseEnabled, setRecReleaseEnabled,
    // Keyboard store
    activeScheme, setActiveScheme, platformOverride, setPlatformOverride, editBehaviour, setEditBehaviour, useGlobalSchemeFor, setUseGlobalSchemeFor,
    // Modland contribution
    clearDismissedHashes,
    // Local state
    isFullscreen, asidDevices, asidSupported,
    webusbSupported, webusbConnected, setWebusbConnected,
    webusbDeviceName, setWebusbDeviceName,
    webusbFirmware, setWebusbFirmware,
    webusbChips, setWebusbChips,
    // Handlers
    toggleFullscreen, setStereoMode, setStereoSeparationValue, setModplugSeparationValue,
    handleClearState,
    // Computed
    visualModeOptions, asidDeviceOptions,
  };
}
