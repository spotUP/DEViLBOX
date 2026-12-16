/**
 * tullePresets.ts - the upstream LOOM-8 tulle presets (github.com/charlesvestal/fm1-loom tools/presets/tulle.py,
 * MPL-2.0, Copyright (c) 2026 Charles Vestal). Values are upstream's 0..127 knobs; tulleFromUpstream scales them to
 * TulleConfig. Sample indexes are the factory bank rows (TULLE_SAMPLE_NAMES).
 * Not carried over: upstream's per-preset filter and effect sends (reverb, delay).
 */

import type { TulleConfig } from './TulleSynth';

export interface TullePreset {
  name: string;
  sample: number;
  knobs: [position: number, spray: number, scan: number];
  grains: [size: number, density: number, pitch: number, width: number];
  shape: [shape: number, reverse: number];
  amp: [attack: number, decay: number, sustain: number, release: number];
  volume: number;
}

export const TULLE_PRESETS: TullePreset[] = [
  { name: 'Tulle', sample: 16, knobs: [40, 30, 12], grains: [80, 70, 0, 90], shape: [0, 0], amp: [60, 90, 118, 90], volume: 100 },
  { name: 'Frozen Keys', sample: 5, knobs: [20, 8, 0], grains: [60, 100, 10, 100], shape: [0, 0], amp: [40, 90, 118, 96], volume: 104 },
  { name: 'Flute Glow', sample: 9, knobs: [50, 40, 20], grains: [70, 90, 90, 127], shape: [0, 45], amp: [70, 90, 118, 100], volume: 96 },
  { name: 'Brass Haze', sample: 8, knobs: [30, 50, 20], grains: [90, 60, 15, 80], shape: [0, 0], amp: [80, 90, 118, 96], volume: 100 },
  { name: 'Vinyl Dust', sample: 11, knobs: [50, 127, 40], grains: [40, 60, 0, 127], shape: [0, 0], amp: [20, 90, 118, 80], volume: 127 },
  { name: 'Hit Stutter', sample: 10, knobs: [10, 5, 0], grains: [35, 110, 0, 60], shape: [110, 0], amp: [0, 80, 110, 60], volume: 96 },
  { name: 'Thick Cloud', sample: 7, knobs: [45, 90, 16], grains: [110, 110, 8, 127], shape: [0, 0], amp: [80, 90, 118, 100], volume: 96 },
  { name: 'Backwards', sample: 16, knobs: [30, 60, 10], grains: [100, 70, 0, 110], shape: [0, 110], amp: [60, 90, 118, 100], volume: 100 },
  { name: 'Bowl Rain', sample: 16, knobs: [50, 110, 20], grains: [40, 80, 30, 127], shape: [115, 30], amp: [0, 90, 118, 80], volume: 100 },
];

export function tulleFromUpstream(p: TullePreset): TulleConfig {
  const k = (v: number) => v / 127;
  return {
    sample: p.sample,
    position: k(p.knobs[0]),
    spray: k(p.knobs[1]),
    scan: k(p.knobs[2]),
    size: k(p.grains[0]),
    density: k(p.grains[1]),
    pitch: k(p.grains[2]),
    width: k(p.grains[3]),
    shape: k(p.shape[0]),
    reverse: k(p.shape[1]),
    attack: k(p.amp[0]),
    decay: k(p.amp[1]),
    sustain: k(p.amp[2]),
    release: k(p.amp[3]),
    volume: k(p.volume),
  };
}

/** Index of the upstream preset this config equals, or -1 once edited. */
export function tullePresetIndex(config: TulleConfig): number {
  return TULLE_PRESETS.findIndex(p => {
    const q = tulleFromUpstream(p);
    return (Object.keys(q) as (keyof TulleConfig)[]).every(k => Math.abs(q[k] - config[k]) < 1e-6);
  });
}
