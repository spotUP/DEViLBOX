/**
 * The MonkSynth singers: twelve from monksynth-ios plus the six upstream factory presets. Names and values are data from charlesvestal/monksynth-ios (MIT), as listed in
 * its characters file; values are the upstream normalized 0..1, order below. They convert to the MONK_PARAMS
 * integers the way monk-wasm/test/monk_host_test.c does (unison: the plugin's count = floor(v * 9 + 1.5)).
 */

import { MONK_PARAMS, monkParamIndex } from './monkParams';

const ORDER = ['vowel', 'head_size', 'glide', 'vibrato', 'vibrato_rate', 'breath', 'attack', 'decay', 'sustain',
  'release', 'unison', 'unison_detune', 'voice_spread', 'delay_mix', 'delay_rate', 'level'] as const;

const SINGERS: ReadonlyArray<readonly [string, readonly number[]]> = [
  ['Jerry', [0.5, 0.5, 0.5, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.8, 0.5, 1]],
  ['Guppo', [0.5, 0.7, 0.5, 0, 0.5, 0.05, 0, 0.05, 0.7, 0.02, 0, 0, 0, 0.95, 0.75, 1]],
  ['Philip', [0.5, 0.6, 0.5, 0.35, 0.2, 0.4, 0.05, 0.1, 0.8, 0.55, 0.9, 0.6, 0.7, 0.9, 0.6, 1]],
  ['Suze', [0.5, 0.92, 0.5, 0.15, 0.85, 0.25, 0, 0, 1, 0.05, 0, 0, 0, 0.8, 0.5, 1]],
  ['Gerald', [0.5, 0.12, 0.75, 0.55, 0.12, 0.85, 0.12, 0.1, 0.85, 0.3, 0, 0, 0, 0.8, 0.5, 1]],
  ['Bess', [0.5, 0.08, 0.9, 0, 0.5, 0.3, 0.08, 0.1, 0.9, 0.6, 0, 0, 0, 0.5, 0.5, 1]],
  ['EeOo', [0.5, 0, 0.4, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.3, 0.5, 1]],
  ['Snider', [0.5, 0.75, 0.5, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0, 0.5, 1]],
  ['Fipsy', [0.445, 0, 0.4, 0.094, 0.5, 0.034, 0.11, 0, 1, 0.041, 0.265, 0.466, 0.178, 0.3, 0.336, 1]],
  ['Peppo', [0.5, 0.25, 0.8, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.6, 0.5, 1]],
  ['Marley', [0.5, 0.5, 0.5, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.8, 0.5, 1]],
  ['Razor', [0.5, 1, 1, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.9, 0.5, 1]],
  // The six upstream factory presets (JonET/monksynth presets/*.vstpreset, MIT; state floats, param ids mapped to ORDER)
  ['Dorje', [0.5, 0, 0.4, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.3, 0.5, 1]],
  ['Jamyang', [0.5, 0.75, 0.5, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0, 0.5, 1]],
  ['Monastary', [0.445236, 0, 0.4, 0.09448819, 0.5, 0.03424656, 0.109589, 0, 1, 0.04109589, 0.2648402, 0.4657534, 0.1780822, 0.3, 0.3356164, 1]],
  ['Ngawang', [0.5, 0.25, 0.8, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.6, 0.5, 1]],
  ['Rabten', [0.5, 0.5, 0.5, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.8, 0.5, 1]],
  ['Tinley', [0.5, 1, 1, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0, 0, 0.9, 0.5, 1]],
];

export interface MonkPreset {
  name: string;
  /** Full MONK_PARAMS vector (Pitch Bend centred) */
  values: number[];
}

export const MONK_PRESETS: readonly MonkPreset[] = SINGERS.map(([name, normalized]) => {
  const values = MONK_PARAMS.map(d => d.def);
  ORDER.forEach((key, i) => {
    const v = normalized[i];
    values[monkParamIndex(key)] = key === 'unison' ? Math.floor(v * 9 + 1.5) : Math.round(v * 10000);
  });
  return { name, values };
});
