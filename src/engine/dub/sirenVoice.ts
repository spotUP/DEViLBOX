/**
 * A persona's dub siren: which preset it reaches for, and how far it bends
 * pitch, LFO rate and LFO depth away from that preset on each fire.
 *
 * Auto Dub fired the same siren every time (one synth voice, square at 440 Hz).
 * Each fire now draws a voice from the persona's taste, so the siren sounds
 * different every time and different personas sound different. DubBus turns
 * the voice into DubSirenSynth.set() calls - the path the MIDI joystick drives -
 * or into a SID preset when the bus runs in SID mode.
 */

export interface SirenTaste {
  /** DubSirenSynth preset ids (DUB_SIREN_PRESETS) this persona plays. */
  synth: readonly string[];
  /** SID siren preset ids (SID_SIREN_PRESETS) this persona plays in SID mode. */
  sid: readonly string[];
  /** LFO rate and depth scatter: each is multiplied by 2^(+-spread). */
  rateSpread: number;
  depthSpread: number;
  /** How far pitch rises (semitones, up only) and LFO rate travels (octaves) over the hold. */
  sweepSemis: number;
  sweepRateOctaves: number;
}

export interface SirenVoice {
  presetId: string;
  /**
   * Start pitch in Hz, or null for the preset's own. Auto Dub starts at 440 Hz:
   * the preset pitches (Foghorn 65 Hz, Submarine 120 Hz) plus downward bends
   * read as "very pitched down" (owner, 2026-12-06).
   */
  baseHz: number | null;
  rateMul: number;
  depthMul: number;
  /** Where the hold ends up, relative to the start. */
  sweepSemis: number;
  sweepRateMul: number;
}

/** The taste a persona without one plays: every preset, moderate scatter. */
export const DEFAULT_SIREN_TASTE: SirenTaste = {
  synth: [
    'dub-siren-alert', 'dub-siren-space', 'dub-siren-submarine', 'dub-siren-police', 'dub-siren-ambulance',
    'dub-siren-cosmic', 'dub-siren-foghorn', 'dub-siren-laser', 'dub-siren-dubplate',
  ],
  sid: ['classic', 'saw-buzz', 'mellow-tri', 'fast-warble', 'deep-pulse', 'screamer', 'slow-tri', 'stutter'],
  rateSpread: 0.5,
  depthSpread: 0.4,
  sweepSemis: 7,
  sweepRateOctaves: 1,
};

/** Auto Dub's siren start pitch: the one every fire used before personas varied it. */
export const AUTO_SIREN_BASE_HZ = 440;

/** One fire's voice. `rng` returns 0..1 (Math.random in the product, seeded in tests). */
export function pickSirenVoice(taste: SirenTaste, sid: boolean, rng: () => number = Math.random): SirenVoice {
  const pool = sid ? taste.sid : taste.synth;
  const pick = pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))] ?? '';
  const signed = (): number => rng() * 2 - 1;
  return {
    presetId: pick,
    baseHz: AUTO_SIREN_BASE_HZ,
    rateMul: 2 ** (signed() * taste.rateSpread),
    depthMul: 2 ** (signed() * taste.depthSpread),
    sweepSemis: rng() * taste.sweepSemis,
    sweepRateMul: 2 ** (signed() * taste.sweepRateOctaves),
  };
}

/** The player's own pick (manual fires): the preset as written, no bend, no sweep. */
export function presetSirenVoice(presetId: string): SirenVoice {
  return { presetId, baseHz: null, rateMul: 1, depthMul: 1, sweepSemis: 0, sweepRateMul: 1 };
}
