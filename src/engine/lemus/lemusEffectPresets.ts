/**
 * Our own presets for the lemus effects (lemus ships one, Default). `params` are the settings that differ from the defaults.
 * Each is set to the level of the dry signal (pink noise and a drum, bass and chord loop, both at -18 dBFS RMS):
 * src/engine/lemus/__tests__/lemusEffectPresets.test.ts.
 */
import type { A3630Knob, A3630ParamKey, A3630Switch } from './a3630';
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

/** Both channels alike. Knob positions 0-1: what they say is in a3630.ts (a3630Text). */
const both = (values: Partial<Record<A3630Knob | A3630Switch, number>>): Partial<Record<A3630ParamKey, number>> =>
  Object.fromEntries(Object.entries(values).flatMap(([name, v]) => [[`a_${name}`, v], [`b_${name}`, v]]));

const A3630_PRESETS: readonly LemusPreset<A3630ParamKey>[] = [
  { name: 'Default', params: {} },
  { name: 'Gentle Glue', params: both({ threshold: 0.667, ratio: 0.333, output: 0.6 }) },
  { name: 'Bus Glue', params: both({ threshold: 0.57, attack: 0.441, release: 0.36, output: 0.71, peak: 1 }) },
  { name: 'French House Pump', params: both({ threshold: 0.55, ratio: 0.771, attack: 0.137, release: 0.274, output: 0.78, peak: 1, knee: 1 }) },
  { name: 'Drum Punch', params: both({ threshold: 0.717, ratio: 0.667, attack: 0.441, release: 0.186, output: 0.54, peak: 1, knee: 1 }) },
  { name: 'Drum Smash', params: both({ threshold: 0.45, ratio: 1, attack: 0, release: 0, output: 0.94, peak: 1, knee: 1 }) },
  { name: 'Bass Leveller', params: both({ threshold: 0.617, ratio: 0.6, attack: 0.288, release: 0.451, output: 0.63, peak: 1 }) },
  { name: 'Vocal Leveller', params: both({ threshold: 0.38, ratio: 0.55, output: 0.88 }) },
  { name: 'Peak Limiter', params: both({ threshold: 0.8, ratio: 1, attack: 0, release: 0.147, output: 0.57, peak: 1, knee: 1 }) },
  { name: 'Slow Swell', params: both({ threshold: 0.617, attack: 0.544, release: 0.767, output: 0.61, peak: 1 }) },
  { name: 'Tight Gate', params: both({ gate: 0.817, rate: 0.1, output: 0.46 }) },
  { name: 'Gate and Squeeze', params: both({ threshold: 0.55, ratio: 0.6, attack: 0.2, release: 0.36, gate: 0.8, rate: 0.2, output: 0.76, peak: 1 }) },
];

export const LEMUS_EFFECT_PRESETS = { LemusRat: RAT_PRESETS, LemusA3630: A3630_PRESETS } as const;
