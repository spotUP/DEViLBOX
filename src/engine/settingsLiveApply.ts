/**
 * Settings that a running engine holds a copy of reach that engine the moment the store changes, whichever control
 * (Settings dialog, SID info panel, USB SID wizard, MCP) changed them. The store stays the single source; this is the
 * one place that pushes it into the playing engines.
 */
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores/useTransportStore';
import { getTrackerReplayer } from '@engine/TrackerReplayer';
import { getDJEngineIfActive } from '@engine/dj/DJEngine';
import { getActiveC64SidEngine } from '@engine/replayer/NativeEngineRouting';
import { getSIDHardwareManager } from '@lib/sid/SIDHardwareManager';
import { LibopenmptEngine, interpolationFilterFor } from '@engine/libopenmpt/LibopenmptEngine';

type Settings = Pick<ReturnType<typeof useSettingsStore.getState>,
  'stereoSeparationMode' | 'stereoSeparation' | 'modplugSeparation' | 'headphonesMode' | 'linearInterpolation' |
  'sidEngine' | 'sidClockSpeed' | 'sidBufferSize' | 'sidHardwareMode'>;

/** The parts of a replayer the separation settings reach (tracker replayer and each DJ deck). */
export interface SeparationTarget {
  setStereoSeparationMode(mode: 'pt2' | 'modplug'): void;
  setStereoSeparation(percent: number): void;
  setModplugSeparation(percent: number): void;
}

export interface LiveApplyDeps {
  replayers(): SeparationTarget[];
  sidHeadphones(enabled: boolean): void;
  interpolationFilter(length: number): void;
  /** Open or close the SID hardware output the user chose. */
  sidHardware(mode: Settings['sidHardwareMode']): void;
  /** A SID tune is playing on an emulator chosen at play start. */
  sidPlaying(): boolean;
  /** Start the playing song again so a new emulator is built from the settings. */
  restart(): Promise<void>;
}

/**
 * The SID emulator (USBSID-Player when hardware output is on), its clock and its buffer are chosen when the engine is built at play start; a playing tune is
 * started again on the new choice (a SID tune has no position another emulator could take over).
 */
export const sidRebuildNeeded = (s: Settings, prev: Settings): boolean =>
  s.sidEngine !== prev.sidEngine || s.sidClockSpeed !== prev.sidClockSpeed || s.sidBufferSize !== prev.sidBufferSize ||
  s.sidHardwareMode !== prev.sidHardwareMode;

export function applySettingsChange(s: Settings, prev: Settings, deps: LiveApplyDeps): void {
  if (s.stereoSeparationMode !== prev.stereoSeparationMode) for (const r of deps.replayers()) r.setStereoSeparationMode(s.stereoSeparationMode);
  if (s.stereoSeparation !== prev.stereoSeparation) for (const r of deps.replayers()) r.setStereoSeparation(s.stereoSeparation);
  if (s.modplugSeparation !== prev.modplugSeparation) for (const r of deps.replayers()) r.setModplugSeparation(s.modplugSeparation);
  if (s.headphonesMode !== prev.headphonesMode) deps.sidHeadphones(s.headphonesMode);
  if (s.linearInterpolation !== prev.linearInterpolation) deps.interpolationFilter(interpolationFilterFor(s.linearInterpolation));
  if (s.sidHardwareMode !== prev.sidHardwareMode) deps.sidHardware(s.sidHardwareMode);
  if (sidRebuildNeeded(s, prev) && deps.sidPlaying()) void deps.restart();
}

const defaultDeps: LiveApplyDeps = {
  replayers: () => {
    const dj = getDJEngineIfActive();
    return dj ? [getTrackerReplayer(), dj.deckA.replayer, dj.deckB.replayer] : [getTrackerReplayer()];
  },
  sidHeadphones: (enabled) => { try { getActiveC64SidEngine()?.setHeadphones(enabled); } catch { /* no SID engine running */ } },
  interpolationFilter: (length) => { if (LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().setInterpolationFilter(length); },
  sidHardware: (mode) => {
    const manager = getSIDHardwareManager();
    // The wizard has connected already when it stores the mode.
    if (manager.mode !== mode) manager.setMode(mode).catch((err) => console.warn('[SIDHardware] mode change failed:', err));
  },
  sidPlaying: () => useTransportStore.getState().isPlaying && getActiveC64SidEngine() !== null,
  restart: async () => {
    const transport = useTransportStore.getState();
    transport.stop();
    await transport.play({ countIn: false });
  },
};

/** Subscribe once at app start; returns the unsubscribe. */
export function installSettingsLiveApply(deps: LiveApplyDeps = defaultDeps): () => void {
  return useSettingsStore.subscribe((s, prev) => applySettingsChange(s, prev, deps));
}
