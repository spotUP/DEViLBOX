/**
 * lacePresets.ts - the upstream LOOM-8 lace presets (github.com/charlesvestal/fm1-loom lace.py, MPL-2.0,
 * Copyright (c) 2026 Charles Vestal). Values are upstream's 0..127 knobs; laceFromUpstream scales them to LaceConfig.
 * filter is upstream's lp24 [cutoff, resonance] (every lace preset keeps lib.py's default 127 / 0, keytrack 64);
 * sends are [delay (FX I), reverb (FX II)].
 * octave (upstream offset, Wood Block +1, Gong -1) and mode (Bowed Wire mono) are carried; the rest of the track page
 * stays at synth.c's tp_info defaults. lfo is upstream's (type, rate, amount, dest, control-or-fade, shape) tuple:
 * Bowed Wire's ("wobble", 92, 74, 64, 20, 0), its dest byte the tremolo (lfoVolume) and its control the fade-in.
 */

import type { LaceConfig } from './LaceSynth';
import { DEFAULT_LACE } from './LaceSynth';

export interface LacePreset {
  name: string;
  material: number;
  knobs: [bright: number, damp: number, position: number];
  amp: [attack: number, decay: number, sustain: number, release: number];
  exciter: [exciter: number, stretch: number, spread: number, hardness: number];
  volume: number;
  filter: [cutoff: number, resonance: number];
  sends: [delay: number, reverb: number];
  octave?: number;   // upstream octave offset, -2..+2
  mode?: number;     // synth.c TP_MODE, 0 poly
  /** upstream wobble LFO: rate, amount, volume (tremolo), fade, shape */
  wobble?: [rate: number, amount: number, volume: number, fade: number, shape: number];
}

export const LACE_PRESETS: LacePreset[] = [
  { name: 'Lace', material: 0, knobs: [64, 50, 30], amp: [0, 64, 127, 90], exciter: [0, 64, 64, 80], volume: 110, filter: [127, 0], sends: [0, 30] },
  { name: 'Rosewood', material: 1, knobs: [56, 70, 40], amp: [0, 64, 127, 70], exciter: [0, 64, 50, 64], volume: 116, filter: [127, 0], sends: [0, 20] },
  { name: 'Kalimba', material: 0, knobs: [70, 66, 20], amp: [0, 64, 127, 64], exciter: [0, 30, 40, 96], volume: 116, filter: [127, 0], sends: [0, 25] },
  { name: 'Church Bell', material: 2, knobs: [70, 30, 25], amp: [0, 64, 127, 110], exciter: [0, 64, 80, 90], volume: 104, filter: [127, 0], sends: [0, 40] },
  { name: 'Glass Harp', material: 3, knobs: [70, 20, 30], amp: [70, 64, 127, 90], exciter: [2, 64, 90, 60], volume: 110, filter: [127, 0], sends: [0, 45] },
  { name: 'Air Glass', material: 3, knobs: [60, 25, 40], amp: [80, 64, 127, 96], exciter: [1, 64, 100, 40], volume: 104, filter: [127, 0], sends: [0, 50] },
  { name: 'Harp', material: 5, knobs: [70, 56, 16], amp: [0, 64, 127, 80], exciter: [0, 66, 70, 70], volume: 116, filter: [127, 0], sends: [0, 30] },
  { name: 'Bowed Wire', mode: 1, material: 5, knobs: [80, 40, 24], amp: [50, 64, 127, 70], exciter: [2, 64, 40, 80], volume: 104, filter: [127, 0], sends: [0, 30], wobble: [92, 74, 64, 20, 0] },
  { name: 'Steel Plate', material: 4, knobs: [96, 36, 12], amp: [0, 64, 127, 100], exciter: [0, 70, 110, 120], volume: 100, filter: [127, 0], sends: [10, 40] },
  { name: 'Wood Block', octave: 1, material: 6, knobs: [80, 60, 30], amp: [0, 64, 127, 40], exciter: [0, 64, 30, 110], volume: 116, filter: [127, 0], sends: [0, 0] },
  { name: 'Gong', octave: -1, material: 7, knobs: [50, 24, 40], amp: [0, 64, 127, 112], exciter: [0, 64, 100, 30], volume: 110, filter: [127, 0], sends: [0, 45] },
  { name: 'Storm Bell', material: 2, knobs: [40, 36, 30], amp: [60, 64, 127, 100], exciter: [1, 64, 110, 50], volume: 104, filter: [127, 0], sends: [0, 50] },
  { name: 'Prayer Bowl', material: 8, knobs: [50, 20, 30], amp: [0, 64, 127, 118], exciter: [0, 64, 90, 40], volume: 110, filter: [127, 0], sends: [0, 40] },
  { name: 'Rubbed Bowl', material: 8, knobs: [56, 16, 40], amp: [80, 64, 127, 100], exciter: [2, 64, 100, 50], volume: 106, filter: [127, 0], sends: [0, 45] },
];

export function laceFromUpstream(p: LacePreset): LaceConfig {
  const k = (v: number) => v / 127;
  return {
    ...DEFAULT_LACE,
    octave: 2 + (p.octave ?? 0),
    mode: p.mode ?? 0,
    material: p.material,
    bright: k(p.knobs[0]),
    damp: k(p.knobs[1]),
    position: k(p.knobs[2]),
    exciter: p.exciter[0],
    stretch: k(p.exciter[1]),
    spread: k(p.exciter[2]),
    hardness: k(p.exciter[3]),
    attack: k(p.amp[0]),
    decay: k(p.amp[1]),
    sustain: k(p.amp[2]),
    release: k(p.amp[3]),
    volume: k(p.volume),
    cutoff: k(p.filter[0]),
    resonance: k(p.filter[1]),
    delaySend: k(p.sends[0]),
    reverbSend: k(p.sends[1]),
    ...(p.wobble ? {
      lfoType: 2, lfoRate: k(p.wobble[0]), lfoAmount: k(p.wobble[1]), lfoVolume: k(p.wobble[2]),
      lfoFade: k(p.wobble[3]), lfoShape: p.wobble[4],
    } : {}),
  };
}

/** Index of the upstream preset this config equals, or -1 once edited. */
export function lacePresetIndex(config: LaceConfig): number {
  return LACE_PRESETS.findIndex(p => {
    const q = laceFromUpstream(p);
    return (Object.keys(q) as (keyof LaceConfig)[]).every(k => Math.abs(q[k] - config[k]) < 1e-6);
  });
}
