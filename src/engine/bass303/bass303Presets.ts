/**
 * bass303Presets.ts - the upstream LOOM-8 acid presets (github.com/charlesvestal/fm1-loom tools/presets/acid.py,
 * MPL-2.0, Copyright (c) 2026 Charles Vestal). Values are upstream's 0..127 pots; bass303FromUpstream scales them
 * to Bass303Config. amp = [soft attack, decay, accent decay, amp decay]; filter = [cutoff, resonance, env mod,
 * low cut]; drive = [drive, drive type (0 off, 1 soft, 2 RAT), shaper]. Upstream's preset volume is the LOOM track
 * level, not an engine pot (LOOM holds the engine VOLUME at 118), so it is not carried over.
 */

import { DEFAULT_BASS303, type Bass303Config } from './Bass303Synth';

export interface Bass303Preset {
  name: string;
  wave: 0 | 1;
  accent: number;
  slide: number;
  tune: number;
  amp: [softAttack: number, decay: number, accentDecay: number, ampDecay: number];
  filter: [cutoff: number, resonance: number, envMod: number, lowCut: number];
  drive: [drive: number, driveType: 0 | 1 | 2, shaper: number];
}

export const BASS303_PRESETS: Bass303Preset[] = [
  { name: 'Acid Line', wave: 0, accent: 80, slide: 21, tune: 64, amp: [32, 50, 7, 51], filter: [55, 96, 70, 86], drive: [30, 1, 27] },
  { name: 'Squelch', wave: 1, accent: 100, slide: 21, tune: 64, amp: [32, 30, 7, 51], filter: [51, 115, 100, 86], drive: [40, 1, 27] },
  { name: 'Rubber', wave: 0, accent: 50, slide: 21, tune: 64, amp: [32, 15, 7, 30], filter: [47, 30, 40, 110], drive: [0, 1, 27] },
  { name: 'RAT Acid', wave: 0, accent: 90, slide: 21, tune: 64, amp: [32, 45, 7, 51], filter: [57, 105, 80, 86], drive: [70, 2, 27] },
  { name: 'Devilfish', wave: 0, accent: 100, slide: 60, tune: 64, amp: [60, 70, 60, 80], filter: [53, 110, 85, 100], drive: [35, 1, 40] },
  { name: 'Garage Square', wave: 1, accent: 40, slide: 15, tune: 64, amp: [32, 20, 7, 25], filter: [45, 20, 35, 86], drive: [0, 1, 10] },
  { name: 'Acid Lead', wave: 0, accent: 80, slide: 30, tune: 64, amp: [32, 60, 20, 70], filter: [59, 100, 75, 86], drive: [20, 1, 27] },
  { name: 'Dub Acid', wave: 1, accent: 70, slide: 40, tune: 64, amp: [50, 100, 30, 90], filter: [55, 90, 60, 86], drive: [25, 1, 27] },
];

export function bass303FromUpstream(p: Bass303Preset): Bass303Config {
  const k = (v: number) => v / 127;
  return {
    ...DEFAULT_BASS303,
    cutoff: k(p.filter[0]), resonance: k(p.filter[1]), envMod: k(p.filter[2]), lowCut: k(p.filter[3]),
    softAttack: k(p.amp[0]), decay: k(p.amp[1]), accentDecay: k(p.amp[2]), ampDecay: k(p.amp[3]),
    accent: k(p.accent), slide: k(p.slide), tune: k(p.tune), wave: p.wave,
    drive: k(p.drive[0]), driveType: p.drive[1] / 2, shaper: k(p.drive[2]),
  };
}

/** Index of the preset the config matches (every parameter but volume, which presets do not carry), or -1 when edited. */
export function bass303PresetIndex(config: Bass303Config): number {
  return BASS303_PRESETS.findIndex(p => {
    const preset = bass303FromUpstream(p);
    return (Object.keys(preset) as (keyof Bass303Config)[]).every(k => k === 'volume' || Math.abs(preset[k] - config[k]) < 1e-6);
  });
}
