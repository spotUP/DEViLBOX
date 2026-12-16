/**
 * atek303Presets.ts - the eight factory presets of the ATEK303 module, copied from FACTORY[] in fm1-dock
 * modules/atek303/atek303/app.c (Javier / Animatek, GPL-3.0-or-later, commit 2dfebb2c): the voice {TUNE, CUTOFF, RESO,
 * ENV MOD, DECAY, ACCENT, WAVE (0 saw, 1 square)} and the effect chain in fx.h order. The firmware starts each from
 * settings_defaults, so the fine-tuning options stay at their defaults. The sequencer part of each row stays unused.
 * Names are upstream's.
 */

import { ATEK303_OSCILLATORS, DEFAULT_ATEK303, type Atek303Config } from './atek303Params';

type Voice = [number, number, number, number, number, number, number];
type Fx = [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

const ROWS: [string, Voice, Fx][] = [
  ['Acid Classic', [0.5, 0.3, 0.78, 0.62, 0.38, 0.7, 0], [0, 0.5, 0.6, 0.6, 0, 0.3, 0.5, 0, 3, 0.4, 0.5, 0.18, 0.6, 0.4, 0.2, 0.08]],
  ['Square Squelch', [0.5, 0.24, 0.86, 0.7, 0.3, 0.75, 1], [1, 0.45, 0.55, 0.6, 0, 0.3, 0.5, 0, 2, 0.35, 0.5, 0.12, 0.6, 0.4, 0.2, 0]],
  ['Rubber Bass', [0.5, 0.18, 0.45, 0.4, 0.55, 0.55, 0], [0, 0.5, 0.6, 0.6, 0, 0.3, 0.5, 0, 3, 0.45, 0.5, 0, 0.6, 0.4, 0.2, 0.05]],
  ['Phrygian Rat', [0.5, 0.28, 0.82, 0.66, 0.34, 0.72, 0], [2, 0.55, 0.5, 0.55, 0, 0.3, 0.5, 0, 3, 0.3, 0.45, 0.1, 0.6, 0.4, 0.2, 0]],
  ['Dub Acid', [0.5, 0.32, 0.72, 0.55, 0.5, 0.6, 0], [0, 0.5, 0.6, 0.6, 0, 0.25, 0.5, 0.15, 5, 0.62, 0.35, 0.32, 0.75, 0.5, 0.3, 0.18]],
  ['Hyper Acid', [0.5, 0.35, 0.9, 0.8, 0.28, 0.85, 0], [3, 0.4, 0.6, 0.5, 0, 0.3, 0.5, 0, 0, 0.3, 0.6, 0.1, 0.6, 0.4, 0.2, 0]],
  ['Flange Worm', [0.5, 0.3, 0.8, 0.6, 0.4, 0.65, 1], [0, 0.5, 0.6, 0.6, 1, 0.2, 0.6, 0.45, 3, 0.35, 0.5, 0.1, 0.6, 0.4, 0.2, 0]],
  ['Space Melt', [0.5, 0.26, 0.7, 0.5, 0.7, 0.5, 1], [0, 0.5, 0.6, 0.6, 0, 0.25, 0.6, 0.35, 4, 0.55, 0.4, 0.3, 0.85, 0.35, 0.4, 0.35]],
];

const VOICE_IDS = ['tuning', 'cutoff', 'resonance', 'envMod', 'decay', 'accent', 'wave'] as const;
const FX_IDS = [
  'driveType', 'drive', 'driveTone', 'driveLevel', 'modType', 'modRate', 'modDepth', 'modMix',
  'delayTime', 'delayFeedback', 'delayTone', 'delayMix', 'reverbDecay', 'reverbDamp', 'reverbPreDelay', 'reverbMix',
] as const;

export interface Atek303Preset {
  name: string;
  config: Atek303Config;
}

export const ATEK303_PRESETS: readonly Atek303Preset[] = ROWS.map(([name, v, fx]) => {
  const config: Atek303Config = { ...DEFAULT_ATEK303 };
  VOICE_IDS.forEach((id, i) => { config[id] = v[i]; });
  config.wave = v[6] * (ATEK303_OSCILLATORS.length - 1);   // upstream WAVE 0..1 -> the list's ends: saw, square
  FX_IDS.forEach((id, i) => { config[id] = fx[i]; });
  return { name, config };
});
