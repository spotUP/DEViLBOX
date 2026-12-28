/**
 * Our own presets for the lemus effects (lemus ships one, Default). `params` are the settings that differ from the defaults.
 * Each is set to the level of the dry signal (pink noise and a drum, bass and chord loop, both at -18 dBFS RMS):
 * src/engine/lemus/__tests__/lemusEffectPresets.test.ts.
 */
import type { RatParamKey } from './lemusEffects';

interface LemusPreset<K extends string> { name: string; params: Partial<Record<K, number>> }

const RAT_PRESETS: readonly LemusPreset<RatParamKey>[] = [
  { name: 'Default', params: {} },
  { name: 'Soft Boost', params: { distortion: 0, filter: 1.5, volume: 6.4 } },
  { name: 'Light Crunch', params: { distortion: 2, filter: 3, volume: 5.6 } },
  { name: 'Bright Bite', params: { distortion: 4, filter: 0.5, volume: 4.8 } },
  { name: 'Bass Grit', params: { distortion: 3, filter: 7, volume: 5.7 } },
  { name: 'Acid Line', params: { distortion: 6, filter: 2.5, volume: 4.8, input: 3 } },
  { name: 'Drum Smash', params: { filter: 3.5, volume: 4.9, input: 9 } },
  { name: 'Thick Lead', params: { distortion: 7.5, filter: 5.5, volume: 4.9 } },
  { name: 'Dark Sustain', params: { distortion: 9, filter: 8.5, volume: 5.5, input: 3 } },
  { name: 'Full Fuzz', params: { distortion: 10, volume: 4.9, input: 12 } },
  { name: 'Muffled Fuzz', params: { distortion: 10, filter: 10, volume: 5.7, input: 18 } },
];

export const LEMUS_EFFECT_PRESETS = { LemusRat: RAT_PRESETS } as const;
