/**
 * miniTone303Presets.ts - the eight factory presets of the Mini-Tone TB-303 engine, copied from tb303_presets in
 * minitone303-wasm/upstream/eng_tb303.c (Stephane Schmitz, GPL-3.0): {WAVE,CUT,RES,ENVM,DEC,ACNT,DRV,PW}
 * {ATK,DEC,SUS,REL} and the mono/legato flag. Names are upstream's.
 */

import type { MiniTone303Config } from './miniTone303Params';

type Row = [string, [number, number, number, number, number, number, number, number], [number, number, number, number], number];

const ROWS: Row[] = [
  ['Acid Line', [0, 50, 90, 90, 80, 100, 10, 64], [0, 60, 127, 25], 1],
  ['Square Bass', [1, 40, 70, 70, 70, 80, 0, 40], [0, 60, 127, 25], 1],
  ['Squelch', [0, 35, 120, 110, 85, 127, 20, 64], [0, 60, 127, 30], 1],
  ['Warm Sub', [1, 25, 30, 20, 95, 40, 0, 64], [0, 70, 127, 30], 1],
  ['Reso Lead', [0, 70, 100, 50, 100, 60, 10, 64], [0, 70, 127, 40], 1],
  ['Zappy', [0, 30, 80, 127, 60, 90, 20, 64], [0, 50, 127, 15], 1],
  ['Dub Stab', [1, 55, 60, 60, 55, 70, 0, 70], [0, 50, 0, 20], 0],
  ['Rave', [0, 60, 110, 100, 75, 110, 40, 64], [0, 60, 127, 25], 1],
];

export interface MiniTone303Preset {
  name: string;
  config: MiniTone303Config;
}

export const MINITONE303_PRESETS: readonly MiniTone303Preset[] = ROWS.map(([name, e, [attack, ampDecay, sustain, release], legato]) => ({
  name,
  config: {
    wave: e[0], cutoff: e[1], resonance: e[2], envMod: e[3], decay: e[4], accent: e[5], drive: e[6], pulseWidth: e[7],
    attack, ampDecay, sustain, release, glide: 0, legato,
  },
}));
