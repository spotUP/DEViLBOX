/**
 * PatternScheduler - the tracker pitch slider's path to the sound.
 *
 * Pattern playback runs in TrackerReplayer (libopenmpt for MOD/XM/S3M/IT);
 * this module only applies useTransportStore.globalPitch + trackerKeyLock to
 * every engine the slider reaches.
 */

import { getToneEngine } from './ToneEngine';
import { getTrackerReplayer } from './TrackerReplayer';
import { applyMasterTuning, masterTuningRatio } from './masterTuning';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores/useTransportStore';
import { computeTempoPitchSplit } from './dj/computeKeyLockShift';
import { applyNativeEnginePitch, setPitchEnginesChangedListener } from './replayer/nativeEnginePitch';

export class PatternScheduler {
  /**
   * Push the tracker pitch slider (useTransportStore.globalPitch + trackerKeyLock)
   * to every engine the slider reaches. The
   * tempo/pitch decision is computeTempoPitchSplit(), the same one a
   * tracker-mode DJ deck uses: with Key Lock on tempo follows the slider and
   * pitch stays at the song's key.
   *
   * Callers never invoke this to move the slider: they write the store, and
   * installPitchStateSync() runs this on every change, so no caller can set the
   * value without the sound following.
   */
  private applyPitchState(): void {
    const { trackerKeyLock, globalPitch } = useTransportStore.getState();
    const split = computeTempoPitchSplit(globalPitch, trackerKeyLock);
    sliderRates.tempo = split.tempoMultiplier;
    const pitchRate = split.pitchMultiplier * masterTuningRatio();
    sliderRates.pitch = pitchRate;
    const tempoRate = split.tempoMultiplier * scratchRate;

    const engine = getToneEngine();
    const replayer = getTrackerReplayer();

    // Tempo: the replayer's tick rate, as on a DJ deck. The song's own BPM
    // (and every Fxx change of it) stays the song's; the slider scales it.
    replayer.setTempoMultiplier(tempoRate);
    applyScratchToEngines();

    // Pitch: sample playback rate for new notes and the ones already playing
    engine.setGlobalPlaybackRate(pitchRate);
    replayer.updateAllPlaybackRates();

    // Pitch: synth detune (cents). Without the master tuning: Tone's A4 carries it for these synths.
    engine.setGlobalDetune(split.detuneCents);

    // Pitch: the synth-bus resampler (WASM/native engines and DevilboxSynths
    // without native controls). Held at 1 while a synth-bus engine applies the
    // pitch itself (applyScratchToEngines above), or the song would be shifted
    // twice. A scratch never moves it: the shifter adds latency per change.
    engine.setSynthBusPitchRate(nativeOwnsBusPitch ? 1 : pitchRate);
  }

  /**
   * A new song is loaded: the slider stays and is applied to the engines again.
   */
  public clearPatternPitchShift(): void {
    this.applyPitchState();
  }

  /**
   * Re-apply the slider as the store holds it (globalPitch + trackerKeyLock).
   * For an engine that has just loaded a song and starts neutral.
   */
  public reapplyGlobalPitch(): void {
    this.applyPitchState();
  }
}

/** The slider's split, kept so a scratch can scale it without re-running the
 *  whole slider path (the synth-bus shifter must not change per frame). */
const sliderRates = { tempo: 1, pitch: 1 };

/** The record's speed while a tracker scratch plays the live song (1 = off). */
let scratchRate = 1;

/** Whether a native engine applied the pitch itself on the last push. */
let nativeOwnsBusPitch = false;

/**
 * The tracker scratch's nudge / backspin speed, multiplied into every engine
 * that keeps its own song clock: replayer tempo, C64 SID, native tempo/pitch
 * engines (Hively) and LibOpenMPT. Without this a nudge reached only the
 * TypeScript replayer, and a song LibOpenMPT plays stayed at 1x (2026-12-09).
 * The replayer's sample pitch stays the scratch controller's own job.
 */
export function setScratchRate(rate: number): void {
  scratchRate = rate;
  getTrackerReplayer().setTempoMultiplier(sliderRates.tempo * rate);
  applyScratchToEngines();
}

/** Tempo and pitch with the scratch applied, for the engines that own a clock. */
function applyScratchToEngines(): void {
  const tempoRate = sliderRates.tempo * scratchRate;
  const pitchRate = sliderRates.pitch * scratchRate;
  // C64 SID: the engine has one speed control (varispeed for CIA-timed
  // tunes, tempo only for VSync tunes); it follows the tempo.
  const c64Engine = getTrackerReplayer().getC64SIDEngine();
  if (c64Engine) c64Engine.setPlaybackRate(tempoRate);
  // Whole-song WASM engines with native tempo/pitch controls
  // (NativeEngineDescriptor.tempoPitch): lossless, no added latency.
  nativeOwnsBusPitch = applyNativeEnginePitch(tempoRate, pitchRate);
  // LibOpenMPT (MOD/XM/S3M/IT opened from a file) renders the whole song to
  // the master input, past the resampler, and splits natively:
  // play.tempo_factor + play.pitch_factor. Lossless, no added latency.
  applyToLibopenmpt(tempoRate, pitchRate);
}

/** libopenmpt rejects factors outside (0, 4]; the scratch hold uses 0.001. */
const clampMptFactor = (f: number): number => Math.min(4, Math.max(0.001, f));

/** The latest factors for LibOpenMPT. Dynamic imports can settle out of order,
 *  so each one applies whatever is newest, never the values it was called with. */
const libopenmptFactors = { tempo: 1, pitch: 1 };

function applyToLibopenmpt(tempoFactor: number, pitchFactor: number): void {
  libopenmptFactors.tempo = clampMptFactor(tempoFactor);
  libopenmptFactors.pitch = clampMptFactor(pitchFactor);
  void import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
    if (!LibopenmptEngine.hasInstance()) return;
    const mpt = LibopenmptEngine.getInstance();
    mpt.setTempoFactor(libopenmptFactors.tempo, 'slider');
    mpt.setPitchFactor(libopenmptFactors.pitch, 'slider');
  }).catch(() => { /* engine not loadable here */ });
}

// Singleton instance
let schedulerInstance: PatternScheduler | null = null;

export const getPatternScheduler = (): PatternScheduler => {
  if (!schedulerInstance) {
    schedulerInstance = new PatternScheduler();
  }
  return schedulerInstance;
};

let uninstallPitchStateSync: (() => void) | null = null;

/**
 * The one path from the tracker pitch slider's value to the sound: every
 * change of useTransportStore.globalPitch or .trackerKeyLock (the slider, the
 * MCP set_global_pitch tool, the DJ view's reset, a song load) is applied by
 * PatternScheduler.applyPitchState, and so is a whole-song engine starting or
 * stopping (nativeEnginePitch). Call once at startup. Returns the uninstaller (tests).
 */
export function installPitchStateSync(): () => void {
  if (uninstallPitchStateSync) return uninstallPitchStateSync;
  const off = useTransportStore.subscribe((state, prev) => {
    if (state.globalPitch !== prev.globalPitch || state.trackerKeyLock !== prev.trackerKeyLock) {
      getPatternScheduler().reapplyGlobalPitch();
    }
  });
  // Stored tuning first, without building the engine: its constructor reads the ratio.
  applyMasterTuning(useSettingsStore.getState().masterTuning);
  const offTuning = useSettingsStore.subscribe((state, prev) => {
    if (state.masterTuning === prev.masterTuning) return;
    applyMasterTuning(state.masterTuning);
    getPatternScheduler().reapplyGlobalPitch();
  });
  setPitchEnginesChangedListener(() => getPatternScheduler().reapplyGlobalPitch());
  uninstallPitchStateSync = () => {
    off();
    offTuning();
    setPitchEnginesChangedListener(null);
    uninstallPitchStateSync = null;
  };
  return uninstallPitchStateSync;
}
