/**
 * PatternScheduler - the tracker pitch slider's path to the sound.
 *
 * Pattern playback runs in TrackerReplayer (libopenmpt for MOD/XM/S3M/IT);
 * this module only applies useTransportStore.globalPitch + trackerKeyLock to
 * every engine the slider reaches.
 */

import { getToneEngine } from './ToneEngine';
import { getTrackerReplayer } from './TrackerReplayer';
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
    const tempoRate = split.tempoMultiplier;
    const pitchRate = split.pitchMultiplier;

    const engine = getToneEngine();
    const replayer = getTrackerReplayer();

    // Tempo: the replayer's tick rate, as on a DJ deck. The song's own BPM
    // (and every Fxx change of it) stays the song's; the slider scales it.
    replayer.setTempoMultiplier(tempoRate);

    // Pitch: sample playback rate for new notes and the ones already playing
    engine.setGlobalPlaybackRate(pitchRate);
    replayer.updateAllPlaybackRates();

    // Pitch: synth detune (cents)
    engine.setGlobalDetune(split.detuneCents);

    // C64 SID: the engine has one speed control (varispeed for CIA-timed
    // tunes, tempo only for VSync tunes); it follows the tempo.
    const c64Engine = replayer.getC64SIDEngine();
    if (c64Engine) {
      c64Engine.setPlaybackRate(tempoRate);
    }

    // Whole-song WASM engines with native tempo/pitch controls
    // (NativeEngineDescriptor.tempoPitch): lossless, no added latency.
    const nativeOwnsBus = applyNativeEnginePitch(tempoRate, pitchRate);

    // Pitch: the synth-bus resampler (WASM/native engines and DevilboxSynths
    // without native controls). Held at 1 while a synth-bus engine applies the
    // pitch itself, or the song would be shifted twice.
    engine.setSynthBusPitchRate(nativeOwnsBus ? 1 : pitchRate);

    // LibOpenMPT (MOD/XM/S3M/IT opened from a file) renders the whole song to
    // the master input, past the resampler, and splits natively:
    // play.tempo_factor + play.pitch_factor. Lossless, no added latency.
    applyToLibopenmpt(tempoRate, pitchRate);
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

/** The latest factors for LibOpenMPT. Dynamic imports can settle out of order,
 *  so each one applies whatever is newest, never the values it was called with. */
const libopenmptFactors = { tempo: 1, pitch: 1 };

function applyToLibopenmpt(tempoFactor: number, pitchFactor: number): void {
  libopenmptFactors.tempo = tempoFactor;
  libopenmptFactors.pitch = pitchFactor;
  void import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
    if (!LibopenmptEngine.hasInstance()) return;
    const mpt = LibopenmptEngine.getInstance();
    mpt.setTempoFactor(libopenmptFactors.tempo);
    mpt.setPitchFactor(libopenmptFactors.pitch);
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
  setPitchEnginesChangedListener(() => getPatternScheduler().reapplyGlobalPitch());
  uninstallPitchStateSync = () => {
    off();
    setPitchEnginesChangedListener(null);
    uninstallPitchStateSync = null;
  };
  return uninstallPitchStateSync;
}
