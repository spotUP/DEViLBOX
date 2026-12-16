/**
 * dfdAcidPresets.ts - the upstream sounds of the DFD ACID ENGINE (github.com/drophlex/DFD-ACID-ENGINE-VIBE,
 * generator/pattern.js, GPL-3.0, drophlex): the ten style sounds (STYLE_SOUND, names from NAMES) and the eleven
 * DIRTY LAB sounds (DIRTY_SOUNDS). Upstream applies a sound by setting every SOUND_KEYS param to the sound's value,
 * or to its PARAMS default when the sound leaves it out (apply_sound); dfdAcidFromPreset does the same.
 */

import { DEFAULT_DFD_ACID, dfdAcidParam, type DfdAcidConfig } from './dfdAcidParams';

export interface DfdAcidPreset {
  name: string;
  sound: Partial<DfdAcidConfig>;
}

/** generator/pattern.js SOUND_KEYS: the params a sound owns; the FX settings outside it stay as they are */
export const DFD_ACID_SOUND_KEYS = [
  'voice', 'wave', 'pw', 'sub', 'detune', 'pdrop', 'pdec', 'fold', 'cutoff', 'res', 'envmod', 'decay', 'accent', 'drive',
  'drive2', 'tone', 'pump_on', 'pump', 'crush_on', 'crush_bits', 'crush_mix', 'ring_on', 'dyn_on', 'mod_on', 'dly_mix',
  'rev_on', 'growl', 'vowel', 'width',
] as const;

const ROTTEN_SAW: Partial<DfdAcidConfig> = { voice: 1, detune: 0.6, fold: 0.5, cutoff: 1500, res: 0.4, envmod: 0.6, decay: 0.24, accent: 0.8, sub: 0.45, drive: 0.85, drive2: 0.7, tone: 0.2, pdrop: 5, pdec: 0.035, growl: 0.35, vowel: 0.25, pump_on: 1, pump: 0.72, crush_on: 1, crush_bits: 10, crush_mix: 0.25, width: 0.6 };

export const DFD_ACID_PRESETS: DfdAcidPreset[] = [
  { name: 'Acid House', sound: { voice: 0, wave: 0, cutoff: 360, res: 0.9, envmod: 0.58, decay: 0.34, accent: 0.88, drive: 0.5, drive2: 0.55, tone: 0.15, dly_mix: 0.14 } },
  { name: 'Acid Techno', sound: { voice: 0, wave: 0, cutoff: 440, res: 0.92, envmod: 0.52, decay: 0.26, accent: 0.9, drive: 0.7, drive2: 0.65, tone: 0.2, width: 0.2 } },
  { name: 'Filter House', sound: { voice: 1, detune: 0.25, wave: 0.2, cutoff: 900, res: 0.45, envmod: 0.3, decay: 0.8, sub: 0.3, pump_on: 1, pump: 0.55, width: 0.5 } },
  { name: 'Big Beat', sound: { voice: 0, wave: 0.4, cutoff: 650, res: 0.7, envmod: 0.6, decay: 0.32, accent: 0.8, drive: 0.85, drive2: 0.6, tone: 0.15 } },
  { name: 'Rave', sound: { voice: 2, detune: 0.35, cutoff: 1400, res: 0.55, envmod: 0.45, decay: 0.32, drive: 0.55, drive2: 0.35, width: 0.6 } },
  { name: 'Braindance', sound: { voice: 0, cutoff: 560, res: 0.88, envmod: 0.72, decay: 0.24, accent: 0.8, drive: 0.4, crush_on: 1, crush_bits: 9, crush_mix: 0.3 } },
  { name: 'Electro', sound: { voice: 0, wave: 1, pw: 0.4, cutoff: 760, res: 0.6, envmod: 0.55, decay: 0.2, drive: 0.65, drive2: 0.45, growl: 0.2, vowel: 0.4 } },
  { name: 'Hypnotic', sound: { voice: 0, cutoff: 340, res: 0.8, envmod: 0.45, decay: 1, dly_mix: 0.3, width: 0.3 } },
  { name: 'Dirty House', sound: ROTTEN_SAW },
  { name: 'Fidget', sound: { voice: 2, detune: 0.4, cutoff: 1500, res: 0.55, envmod: 0.6, decay: 0.2, drive: 0.7, drive2: 0.5, pdrop: 12, pdec: 0.07, growl: 0.3, vowel: 0.65, pump_on: 1, pump: 0.55, width: 0.6 } },
  { name: 'Rotten Saw', sound: ROTTEN_SAW },
  { name: 'Teuton Grind', sound: { voice: 1, detune: 0.35, fold: 0.8, cutoff: 1000, res: 0.55, envmod: 0.5, decay: 0.3, accent: 0.7, sub: 0.55, drive: 1, drive2: 0.85, tone: 0.1, growl: 0.55, vowel: 0.1, pump_on: 1, pump: 0.8, width: 0.45 } },
  { name: 'Talking Filth', sound: { voice: 1, detune: 0.45, fold: 0.6, cutoff: 900, res: 0.5, envmod: 0.75, decay: 0.28, accent: 0.9, sub: 0.5, drive: 0.9, drive2: 0.75, growl: 0.85, vowel: 0.05, pump_on: 1, pump: 0.7, crush_on: 1, crush_bits: 11, crush_mix: 0.2, width: 0.55 } },
  { name: 'Zap Cannon', sound: { voice: 2, detune: 0.5, fold: 0.35, cutoff: 2000, res: 0.45, envmod: 0.55, decay: 0.16, accent: 0.8, drive: 0.8, drive2: 0.65, tone: 0.25, pdrop: 16, pdec: 0.055, growl: 0.2, vowel: 0.6, pump_on: 1, pump: 0.62, width: 0.7 } },
  { name: 'Octave Monster', sound: { voice: 1, detune: 0.75, fold: 0.3, cutoff: 800, res: 0.35, envmod: 0.7, decay: 0.22, accent: 0.75, sub: 0.7, drive: 0.8, drive2: 0.55, pdrop: 2, pdec: 0.03, growl: 0.4, vowel: 0.3, pump_on: 1, pump: 0.78, width: 0.5 } },
  { name: 'Broken Speaker', sound: { voice: 0, wave: 1, pw: 0.22, cutoff: 2600, res: 0.35, envmod: 0.35, decay: 0.2, accent: 0.8, sub: 0.4, drive: 0.9, drive2: 1, tone: 0.35, crush_on: 1, crush_bits: 5, crush_mix: 0.65, pump_on: 1, pump: 0.65, width: 0.3 } },
  { name: 'Squeal Pig', sound: { voice: 0, wave: 0, cutoff: 620, res: 0.94, envmod: 0.85, decay: 0.3, accent: 0.95, drive: 1, drive2: 0.8, tone: 0.2, fold: 0.35, growl: 0.3, vowel: 0.7, pump_on: 1, pump: 0.55, dly_mix: 0.16, width: 0.35 } },
  { name: 'Acid Filth', sound: { voice: 0, wave: 0, cutoff: 480, res: 0.9, envmod: 0.7, decay: 0.26, accent: 0.9, sub: 0.35, drive: 0.95, drive2: 0.9, tone: 0.15, fold: 0.55, pump_on: 1, pump: 0.6, crush_on: 1, crush_bits: 9, crush_mix: 0.2, width: 0.4 } },
  { name: 'Gutter Stab', sound: { voice: 1, detune: 0.45, fold: 0.6, cutoff: 2400, res: 0.5, envmod: 0.75, decay: 0.11, accent: 0.85, sub: 0.3, drive: 0.95, drive2: 0.7, pdrop: 7, pdec: 0.022, growl: 0.45, vowel: 0.55, pump_on: 1, pump: 0.68, crush_on: 1, crush_bits: 8, crush_mix: 0.35, width: 0.75 } },
  { name: 'Bass Slab', sound: { voice: 1, detune: 0.22, fold: 0.2, cutoff: 450, res: 0.3, envmod: 0.4, decay: 0.4, sub: 0.85, drive: 0.7, drive2: 0.45, growl: 0.25, vowel: 0, pump_on: 1, pump: 0.85, width: 0.25 } },
  { name: 'Rave Siren', sound: { voice: 2, detune: 0.9, fold: 0.4, cutoff: 3200, res: 0.55, envmod: 0.4, decay: 0.5, drive: 0.6, drive2: 0.6, pdrop: 24, pdec: 0.25, growl: 0.15, vowel: 0.8, pump_on: 1, pump: 0.5, rev_on: 1, width: 0.8 } },
];

/** upstream apply_sound: every SOUND_KEYS param to the sound's value, else its default; the rest kept from `base` */
export function dfdAcidFromPreset(preset: DfdAcidPreset, base: DfdAcidConfig = DEFAULT_DFD_ACID): DfdAcidConfig {
  const out = { ...base };
  for (const k of DFD_ACID_SOUND_KEYS) out[k] = preset.sound[k] ?? dfdAcidParam(k)!.def;
  return out;
}
