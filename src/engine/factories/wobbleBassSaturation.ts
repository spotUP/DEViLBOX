/**
 * The two saturation stages of the WobbleBass: the filter drive before the filter and the
 * distortion section after it.
 *
 * Both soft stages are unity-slope tanh WaveShapers (`makeSaturationCurve`), not `Tone.Distortion`.
 * That curve has a small-signal gain of 3.7× at drive 30 and 4.8× at drive 40 under a ceiling of
 * 0.35, so the preset's 5 ms amplitude attack reached the ceiling within ~1 ms and every note
 * started with a thump; its `oversample: '2x'` also delayed the synth by ~128 samples (2.6 ms at
 * 48 kHz) per stage, so the bass played ~5 ms behind the sample channels in a hybrid song.
 * Measured 2026-10-22 on a tap after the filter: onset +2.8 ms, 70% of the steady level within
 * 1 ms of onset, identical cold and warm.
 *
 * Every stage only gets quieter as it is driven, so each has a makeup gain that the synth sets after it.
 */
import * as Tone from 'tone';
import type { WobbleBassConfig } from '@typedefs/instrument';
import { makeSaturationCurve, softDriveK, fuzzDriveK } from '@/lib/audio/saturationCurve';

/**
 * Wave folder of the hard type: the Tone.Chebyshev curve x * sin(n * acos(x)) / sin(acos(x)), read only up to
 * FOLD_REACH. At full scale that curve is n times as loud as anywhere else (51 times at drive 100).
 * Odd orders only: an even one turns silence into an offset.
 */
const FOLD_REACH = 0.7;
const fold = (x: number, drive: number) => {
  const angle = Math.acos(FOLD_REACH * Math.max(-1, Math.min(1, x)));
  return (x * Math.sin((1 + 2 * Math.round(drive / 4)) * angle)) / Math.sin(angle);
};

/** Rounds to 12 bits at drive 0 and 2 bits at drive 100. */
const crush = (x: number, drive: number) => {
  const step = 0.5 ** (Math.max(2, 12 - Math.floor(drive / 10)) - 1);
  return step * Math.round(x / step);
};

/** Gain that brings a sine of the synth's usual peak back to its own level after `shape`. */
function makeup(shape: (x: number) => number): number {
  const PEAK = 0.5;
  let before = 0, after = 0;
  for (let i = 0; i < 256; i++) {
    const x = PEAK * Math.sin((2 * Math.PI * (i + 0.5)) / 256);
    before += x * x;
    after += shape(x) ** 2;
  }
  return Math.sqrt(before / after);
}
const softClip = (k: number) => (x: number) => Math.tanh(k * x) / k;

export const wobbleFilterDriveMakeup = (drive: number): number => (drive > 0 ? makeup(softClip(softDriveK(drive))) : 1);

export function wobbleDistortionMakeup({ enabled, type, drive }: WobbleBassConfig['distortion']): number {
  if (!enabled) return 1;
  switch (type) {
    case 'soft': return makeup(softClip(softDriveK(drive)));
    case 'fuzz': return makeup(softClip(fuzzDriveK(drive)));
    // The folds move energy up to where the ear is more sensitive, so equal energy is
    // louder (up to 6 dB at drive 100), and the folded peaks stand higher than those of the other types.
    case 'hard': return makeup((x) => fold(x, drive)) / (1.5 + drive / 100);
    default: return 1;
  }
}

/** The pre-filter drive stage, or null when the drive is 0. */
export function createWobbleFilterDrive(drive: number): Tone.WaveShaper | null {
  if (drive <= 0) return null;
  return new Tone.WaveShaper(makeSaturationCurve(softDriveK(drive)));
}

/** The post-filter distortion stage, or null when the section is disabled. */
export function createWobbleDistortion(section: WobbleBassConfig['distortion']): Tone.ToneAudioNode | null {
  if (!section.enabled) return null;
  switch (section.type) {
    case 'soft':
      return new Tone.WaveShaper(makeSaturationCurve(softDriveK(section.drive)));
    case 'hard':
      return new Tone.WaveShaper((x) => fold(x, section.drive), 8192);
    case 'fuzz':
      return new Tone.WaveShaper(makeSaturationCurve(fuzzDriveK(section.drive)));
    case 'bitcrush':
      // Tone.BitCrusher's worklet does the same rounding, but is silent until its module has loaded: a gap in a held note.
      return new Tone.WaveShaper((x) => crush(x, section.drive), 65536);
    default:
      return null;
  }
}
