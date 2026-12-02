/**
 * Break chop rules of the Up Rough softsynth, as data and small pure functions.
 *
 * Ported from the Up Rough demo system (the owner's own code):
 *   tools/breakchop.py         _classify_slice, rhythmic_chop_break STYLE_PATTERNS, chop_bar_triggers
 *   tools/rom_sample_match.py  classify_slice_drums (DRUM_HIT_GATE), gen_bar_pairs, _mutate_chop_bar
 *
 * This is the one home of these rules in DEViLBOX: the beat slicer
 * (lib/audio/BeatSliceAnalyzer) and the chop pattern generator
 * (lib/audio/BreakPatternGenerator) import them from here; the softsynth's own
 * step accent, groove templates and Lfsr stay in hitPlacement.ts.
 */

import { Lfsr } from './hitPlacement';

export type HitClass = 'kick' | 'snare' | 'hat' | 'ghost';

/** rom_sample_match.DRUM_HIT_GATE: a kick or snare quieter than this share of the loudest slice is a ghost. */
export const DRUM_HIT_GATE = 0.35;

export interface HitFeatures {
  durationS: number;
  /** Peak level of the slice and of the loudest slice of the break. */
  amp: number; loudest: number;
  /** Spectrum share below 200 Hz and above 4 kHz (0-1), and the spectral centroid in Hz. */
  sub: number; hi: number; centroid: number;
}

/** breakchop._classify_slice thresholds, then the ghost gate of classify_slice_drums. */
export function classifyHit(f: HitFeatures): HitClass {
  if (f.durationS < 0.04) return 'hat';
  // Shares are of the attack power spectrum. Measured on the repo Amen: hat hi 0.82+, snare hi 0.30-0.38 with
  // centroid 3100-3600 Hz, kick sub 0.70. The demo thresholds (3500 Hz, 0.45, 600 Hz) are for whole-slice magnitude.
  if (f.hi > 0.6) return 'hat';
  if (f.amp < DRUM_HIT_GATE * f.loudest) return 'ghost';
  if (f.sub > 0.35) return 'kick';
  return 'snare';
}

export type ChopStyle = 'jungle' | 'drum_and_bass' | 'half_time' | 'boom_bap';

export interface ChopStyleSteps { kick: readonly number[]; snare: readonly number[]; hat: readonly number[] }

const ODD_STEPS = [1, 3, 5, 7, 9, 11, 13, 15];

/**
 * Class step grids per style. `jungle` and `boom_bap` are breakchop.STYLE_PATTERNS
 * verbatim; `drum_and_bass` (two-step) and `half_time` are DEViLBOX additions.
 */
export const CHOP_STYLE_STEPS: Record<ChopStyle, ChopStyleSteps> = {
  jungle: { kick: [0, 2, 8, 10], snare: [4, 6, 12, 14], hat: ODD_STEPS },
  boom_bap: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14] },
  drum_and_bass: { kick: [0, 10], snare: [4, 12], hat: [2, 6, 8, 14] },
  half_time: { kick: [0, 10], snare: [8], hat: [2, 4, 6, 12, 14] },
};

/** _mutate_chop_bar._BACKBONE_STEPS: the quarter notes no edit may move or remove. */
export const BACKBONE_STEPS: ReadonlySet<number> = new Set([0, 4, 8, 12]);

/** gen_bar_pairs: the steps a reversed snare may sit on, each swelling into a quarter note. */
export const REVERSE_SNARE_STEPS: readonly number[] = [3, 7, 11, 15];

/** chop_bar_triggers: every bar draws from its own stream, so a bar is stable when its neighbours change. */
export function chopBarStream(seed: number, bar: number): Lfsr {
  return new Lfsr(seed * 449 + bar);
}

/** gen_bar_pairs: pick from a pool, never the slice that just played (unless the pool has only that one). */
export function pickNoRepeat(pool: readonly number[], last: number, rnd: Lfsr): number {
  const choices = pool.length > 1 ? pool.filter((s) => s !== last) : pool;
  return choices[Math.min(choices.length - 1, Math.floor(rnd.next() * choices.length))]!;
}

/**
 * gen_bar_pairs density bias: above 0.5 a rest may become a ghost, below 0.5 a hit
 * may become a rest; the quarter notes are never touched. 0.5 draws nothing.
 */
export function densityBias(density: number, filled: boolean, step: number, rnd: Lfsr): 'ghost' | 'rest' | null {
  if (BACKBONE_STEPS.has(step)) return null;
  if (density > 0.5 && !filled) return rnd.next() < (density - 0.5) * 1.6 ? 'ghost' : null;
  if (density < 0.5 && filled) return rnd.next() < (0.5 - density) * 1.4 ? 'rest' : null;
  return null;
}
