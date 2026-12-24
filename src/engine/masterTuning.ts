/**
 * Master tuning (Settings > Audio): the concert pitch A4 plays at.
 *
 * Two carriers, so nothing is tuned twice:
 * - Tone.js synths take their Hz from note names through Tone's own A4.
 * - Everything the tracker pitch slider can shift (samples, the synth bus,
 *   libopenmpt, Hively) gets masterTuningRatio() on top of the slider's pitch
 *   (PatternScheduler.applyPitchState). Those synths keep computing at 440.
 */
import * as Tone from 'tone';

// Within +-39 cents: Tone.Sampler releases by nearest note name, which holds below 50 cents.
export const MASTER_TUNING_MIN = 430;
export const MASTER_TUNING_MAX = 450;
export const MASTER_TUNING_DEFAULT = 440;

let ratio = 1;

/** Current tuning as a pitch factor; 1 at 440 Hz. */
export const masterTuningRatio = (): number => ratio;

export function applyMasterTuning(hz: number): void {
  const a4 = Number.isFinite(hz) ? Math.min(MASTER_TUNING_MAX, Math.max(MASTER_TUNING_MIN, hz)) : MASTER_TUNING_DEFAULT;
  ratio = a4 / MASTER_TUNING_DEFAULT;
  Tone.FrequencyClass.A4 = a4;
}
