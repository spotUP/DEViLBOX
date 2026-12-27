/**
 * BPM Sync Utilities
 *
 * Pure utility module for computing BPM-synced timing values.
 * No Tone.js or React dependencies.
 */

import { reTapeEchoMsToRate, reTapeEchoRateToMs } from './effects/reTapeEchoRate';
import { re201MsToRate, re201RateToMs } from './effects/re201Rate';

// All supported musical subdivisions
export type SyncDivision =
  | '1/1' | '1/2' | '1/4' | '1/8' | '1/16' | '1/32'
  | '1/2d' | '1/4d' | '1/8d' | '1/16d'
  | '1/2t' | '1/4t' | '1/8t';

/**
 * Multipliers relative to one quarter note.
 * 1/4 = 1.0 beat, 1/8 = 0.5, dotted = 1.5×, triplet = 2/3×
 */
export const DIVISION_MULTIPLIERS: Record<SyncDivision, number> = {
  '1/1':  4.0,
  '1/2':  2.0,
  '1/4':  1.0,
  '1/8':  0.5,
  '1/16': 0.25,
  '1/32': 0.125,
  '1/2d': 3.0,     // dotted half = 2 * 1.5
  '1/4d': 1.5,     // dotted quarter
  '1/8d': 0.75,    // dotted eighth
  '1/16d': 0.375,  // dotted sixteenth
  '1/2t': 4 / 3,   // half-note triplet
  '1/4t': 2 / 3,   // quarter-note triplet
  '1/8t': 1 / 3,   // eighth-note triplet
};

/** Convert BPM + division to milliseconds */
export function bpmToMs(bpm: number, division: SyncDivision): number {
  const quarterMs = 60000 / bpm;
  return quarterMs * DIVISION_MULTIPLIERS[division];
}

/** Convert BPM + division to seconds */
export function bpmToSeconds(bpm: number, division: SyncDivision): number {
  return bpmToMs(bpm, division) / 1000;
}

/** Convert BPM + division to Hz (for LFO-rate effects like chorus/phaser) */
export function bpmToHz(bpm: number, division: SyncDivision): number {
  const ms = bpmToMs(bpm, division);
  return 1000 / ms;
}

/** Grouped divisions for UI dropdown */
export const SYNC_DIVISIONS: { value: SyncDivision; label: string; category: 'Straight' | 'Dotted' | 'Triplet' }[] = [
  { value: '1/1',  label: '1/1',   category: 'Straight' },
  { value: '1/2',  label: '1/2',   category: 'Straight' },
  { value: '1/4',  label: '1/4',   category: 'Straight' },
  { value: '1/8',  label: '1/8',   category: 'Straight' },
  { value: '1/16', label: '1/16',  category: 'Straight' },
  { value: '1/32', label: '1/32',  category: 'Straight' },
  { value: '1/2d', label: '1/2.',  category: 'Dotted' },
  { value: '1/4d', label: '1/4.',  category: 'Dotted' },
  { value: '1/8d', label: '1/8.',  category: 'Dotted' },
  { value: '1/16d', label: '1/16.', category: 'Dotted' },
  { value: '1/2t', label: '1/2T',  category: 'Triplet' },
  { value: '1/4t', label: '1/4T',  category: 'Triplet' },
  { value: '1/8t', label: '1/8T',  category: 'Triplet' },
];

/**
 * Maps effect types to their syncable parameter(s).
 * unit: 'seconds' | 'ms' | 'hz' | 're201Rate' | 'reTapeEchoRate'
 */
export const SYNCABLE_EFFECT_PARAMS: Record<string, { param: string; unit: 'seconds' | 'ms' | 'hz' | 're201Rate' | 'reTapeEchoRate' }[]> = {
  Delay:          [{ param: 'time', unit: 'seconds' }],
  FeedbackDelay:  [{ param: 'time', unit: 'seconds' }],
  PingPongDelay:  [{ param: 'time', unit: 'seconds' }],
  SpaceEcho:      [{ param: 'rate', unit: 'ms' }],
  SpaceyDelayer:  [{ param: 'firstTap', unit: 'ms' }],
  RETapeEcho:     [{ param: 'repeatRate', unit: 'reTapeEchoRate' }],
  RE201:          [{ param: 'repeatRate', unit: 're201Rate' }],
  AnotherDelay:   [{ param: 'delayTime', unit: 'ms' }],
  Chorus:         [{ param: 'frequency', unit: 'hz' }],
  BiPhase:        [{ param: 'rateA', unit: 'hz' }],
  VintageDelay:   [{ param: 'time', unit: 'ms' }],
  ArtisticDelay:  [{ param: 'timeL', unit: 'ms' }, { param: 'timeR', unit: 'ms' }],
  ReverseDelay:   [{ param: 'time', unit: 'ms' }],
  SlapbackDelay:  [{ param: 'time', unit: 'ms' }],
  ZamDelay:       [{ param: 'time', unit: 'ms' }],
  Della:          [{ param: 'time', unit: 'ms' }],
  AmbientDelay:   [{ param: 'time', unit: 'ms' }],
  Masha:          [{ param: 'time', unit: 'ms' }],
  AutoFilter:     [{ param: 'frequency', unit: 'hz' }],
  AutoPanner:     [{ param: 'frequency', unit: 'hz' }],
  Tremolo:        [{ param: 'frequency', unit: 'hz' }],
  Phaser:         [{ param: 'frequency', unit: 'hz' }],
};

/**
 * Compute the final synced value for a specific effect parameter.
 * Returns the value in the correct unit for that effect.
 */
export function computeSyncedValue(
  bpm: number,
  division: SyncDivision,
  unit: 'seconds' | 'ms' | 'hz' | 're201Rate' | 'reTapeEchoRate',
): number {
  switch (unit) {
    case 'seconds':
      return bpmToSeconds(bpm, division);
    case 'ms':
      return bpmToMs(bpm, division);
    case 'hz':
      return bpmToHz(bpm, division);
    case 're201Rate': {
      // Head 1 runs from 50 to 700 ms: halve or double a note outside it, so the repeats stay on the beat.
      let ms = bpmToMs(bpm, division);
      while (ms > re201RateToMs(0)) ms /= 2;
      while (ms < re201RateToMs(1)) ms *= 2;
      return re201MsToRate(ms);
    }
    case 'reTapeEchoRate': {
      // The head stops at 155 ms: halve a longer note until it fits, so the repeats stay on the beat.
      let ms = bpmToMs(bpm, division);
      while (ms > reTapeEchoRateToMs(0)) ms /= 2;
      return reTapeEchoMsToRate(ms);
    }
    default:
      return bpmToMs(bpm, division);
  }
}

/** A value in an engine unit back to milliseconds. A unit not listed has no known time: the control shows none. */
const UNIT_TO_MS: Record<string, (value: number) => number> = {
  seconds: (value) => value * 1000,
  ms: (value) => value,
  hz: (value) => 1000 / value,
  reTapeEchoRate: reTapeEchoRateToMs,
  re201Rate: re201RateToMs,
};

export interface SyncedTime {
  /** The time the effect is set to, in milliseconds */
  ms: number;
  /** The note that time is, or null when it is no note (the effect stopped at its limit) */
  note: string | null;
  /** How the chosen note was changed to fit the effect; null when it plays as chosen */
  fit: 'halved' | 'doubled' | 'limit' | null;
}

/**
 * The note and time Sync really sets on an effect, read back from the value the engine sends
 * (computeSyncedValue, then fitSyncedTime), so the screen cannot name a time that does not sound.
 */
export function syncedTimeThatSounds(effectType: string, bpm: number, division: SyncDivision): SyncedTime | null {
  const entry = SYNCABLE_EFFECT_PARAMS[effectType]?.[0];
  const toMs = entry && UNIT_TO_MS[entry.unit];
  if (!toMs) return null;
  const ms = toMs(fitSyncedTime(effectType, computeSyncedValue(bpm, division, entry.unit)));
  const label = SYNC_DIVISIONS.find((d) => d.value === division)?.label ?? division;
  const ratio = ms / bpmToMs(bpm, division);
  const steps = Math.round(Math.log2(ratio));
  if (!(Math.abs(ratio / 2 ** steps - 1) < 0.005)) return { ms, note: null, fit: 'limit' };
  if (steps === 0) return { ms, note: label, fit: null };
  // '1/4.' halved twice is '1/16.'; '1/1' doubled is '2/1'.
  const [, denominator, suffix] = /^1\/(\d+)(.*)$/.exec(label) ?? [];
  const parts = Number(denominator) / 2 ** steps;
  return { ms, note: parts >= 1 ? `1/${parts}${suffix}` : `${1 / parts}/1${suffix}`, fit: steps < 0 ? 'halved' : 'doubled' };
}

/** Check if an effect config has BPM sync enabled */
export function isEffectBpmSynced(params: Record<string, number | string> | undefined): boolean {
  return params?.bpmSync === 1;
}

/** Get the sync division from effect parameters, with fallback */
export function getEffectSyncDivision(params: Record<string, number | string>): SyncDivision {
  const div = params.syncDivision as string;
  if (div && div in DIVISION_MULTIPLIERS) return div as SyncDivision;
  return '1/8';
}

/**
 * The range a delay's setter keeps its time in, in the unit of SYNCABLE_EFFECT_PARAMS. Effects not listed have
 * no limit to meet (LFO rates), or fit the note while converting it to their own unit.
 */
const SYNCED_TIME_RANGE: Record<string, [min: number, max: number]> = {
  Delay:         [0, 1],
  FeedbackDelay: [0, 1],
  PingPongDelay: [0, 1],
  SpaceEcho:     [10, 1500],
  SpaceyDelayer: [10, 2000],
  AnotherDelay:  [1, 2000],
  VintageDelay:  [10, 2000],
  ArtisticDelay: [10, 2000],
  ReverseDelay:  [10, 2000],
  SlapbackDelay: [10, 120],
  ZamDelay:      [10, 2000],
  Della:         [50, 2000],
  AmbientDelay:  [10, 2000],
  Masha:         [10, 500],
};

/** Halve a note too long for the effect, or double one too short, so its repeats stay on the beat. */
export function fitSyncedTime(effectType: string, value: number): number {
  const range = SYNCED_TIME_RANGE[effectType];
  if (!range || !(value > 0) || !Number.isFinite(value)) return value;
  let fitted = value;
  while (fitted > range[1]) fitted /= 2;
  while (fitted < range[0]) fitted *= 2;
  return fitted;
}

/** The parameters Sync sets at this tempo, as the effect stores them; none with Sync off. */
export function syncedParameters(effectType: string, params: Record<string, number | string>, bpm: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isEffectBpmSynced(params)) return out;
  const division = getEffectSyncDivision(params);
  for (const { param, unit } of SYNCABLE_EFFECT_PARAMS[effectType] ?? []) {
    out[param] = fitSyncedTime(effectType, computeSyncedValue(bpm, division, unit));
  }
  return out;
}
