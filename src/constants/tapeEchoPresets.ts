/**
 * Tape Echo factory presets: the six wear profiles of the degradation spec
 * (thoughts/shared/plans/2026-12-02_tape-echo-degradation-spec.md, section 15).
 * Every preset sets every control, so applying one over any stored record
 * (old parameter names included) gives the same sound.
 *
 * Warm Tape is the default sound: it equals TAPE_ECHO_DEFAULTS in
 * src/engine/effects/TapeDelayEffect.ts (asserted in tapeEchoLoopWear.test.ts).
 * The values are written out here so this file loads without the audio engine.
 */
import type { TapeEchoParam } from '@engine/effects/TapeDelayEffect';

export interface TapeEchoPreset {
  name: string;
  description: string;
  params: Record<TapeEchoParam, number>;
}

/** Tape Curve choices, index = the `curve` parameter. */
export const TAPE_ECHO_CURVES = ['Clean', 'Soft', 'Warm', 'Hard', 'Overloaded'] as const;

export const TAPE_ECHO_PRESETS: TapeEchoPreset[] = [
  {
    name: 'Clean Digital',
    description: 'No wear: every repeat is the same sound, only quieter',
    params: { delayTime: 0.3, feedback: 0.45, mix: 0.5, darkness: 0, saturation: 0, softness: 0, hiss: 0, age: 0, wow: 0, flutter: 0, wowRate: 0.5, flutterRate: 6, curve: 0 },
  },
  {
    name: 'Warm Tape',
    description: 'Well-kept machine: gentle high loss and saturation, a little drift',
    params: { delayTime: 0.3, feedback: 0.45, mix: 0.5, darkness: 0.3, saturation: 0.25, softness: 0.2, hiss: 0.1, age: 0.5, wow: 0.15, flutter: 0.1, wowRate: 0.5, flutterRate: 6, curve: 2 },
  },
  {
    name: 'Old Tape',
    description: 'Worn tape: repeats darken fast, hiss builds, pitch drifts',
    params: { delayTime: 0.33, feedback: 0.5, mix: 0.5, darkness: 0.5, saturation: 0.4, softness: 0.4, hiss: 0.35, age: 0.7, wow: 0.35, flutter: 0.25, wowRate: 0.4, flutterRate: 6, curve: 1 },
  },
  {
    name: 'Damaged Tape',
    description: 'Failing machine: heavy saturation, loud hiss, unstable pitch',
    params: { delayTime: 0.28, feedback: 0.55, mix: 0.5, darkness: 0.65, saturation: 0.7, softness: 0.5, hiss: 0.6, age: 0.9, wow: 0.7, flutter: 0.6, wowRate: 0.9, flutterRate: 9, curve: 4 },
  },
  {
    name: 'Dub Echo',
    description: 'Long dark repeats that compress into the tape and hold on',
    params: { delayTime: 0.375, feedback: 0.7, mix: 0.5, darkness: 0.45, saturation: 0.5, softness: 0.3, hiss: 0.15, age: 0.6, wow: 0.2, flutter: 0.1, wowRate: 0.3, flutterRate: 5, curve: 3 },
  },
  {
    name: 'Lo-Fi Cassette',
    description: 'Short narrow repeats: dull, soft, hissy and wobbling',
    params: { delayTime: 0.18, feedback: 0.4, mix: 0.45, darkness: 0.6, saturation: 0.45, softness: 0.6, hiss: 0.5, age: 0.75, wow: 0.5, flutter: 0.45, wowRate: 0.8, flutterRate: 8, curve: 1 },
  },
];
