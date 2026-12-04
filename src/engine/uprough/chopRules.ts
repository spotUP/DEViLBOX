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

import { GROOVE_TEMPLATES, Lfsr } from './hitPlacement';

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

export type ChopStyle =
  | 'jungle' | 'drum_and_bass' | 'half_time' | 'boom_bap'
  | 'breakcore' | 'footwork' | 'garage_two_step' | 'hardcore';

export interface ChopStyleSteps { kick: readonly number[]; snare: readonly number[]; hat: readonly number[] }

const ODD_STEPS = [1, 3, 5, 7, 9, 11, 13, 15];

/**
 * Class step grids per style. `jungle` and `boom_bap` are breakchop.STYLE_PATTERNS
 * verbatim; `drum_and_bass` (two-step) and `half_time` are DEViLBOX additions.
 * Round 2 styles, each from a named source:
 * - `breakcore`: breakchop jungle grid verbatim; the style is in its fill rules (Amen edits at
 *   speed: rolls every two bars, heavier stutter; Wikipedia "Breakcore", Venetian Snares edits).
 * - `footwork`: kick on the tresillo 3+3+2 twice per bar (Wikipedia "Footwork (genre)": syncopated
 *   kick, triplet feel; "Tresillo (rhythm)"), snare on two and four, 1/8 offbeat hats.
 * - `garage_two_step`: kick = housegroove._TS_KICKS[0] (demo system s59 2-step pool), clap
 *   backbeat on two and four, every odd 16th as hats (housegroove "16th" 2-step shuffle grid).
 * - `hardcore`: breakchop golden_era verbatim (four-to-the-floor kick under the backbeat;
 *   Wikipedia "Breakbeat hardcore": four-on-the-floor rhythms combined with breakbeats).
 */
export const CHOP_STYLE_STEPS: Record<ChopStyle, ChopStyleSteps> = {
  jungle: { kick: [0, 2, 8, 10], snare: [4, 6, 12, 14], hat: ODD_STEPS },
  boom_bap: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14] },
  drum_and_bass: { kick: [0, 10], snare: [4, 12], hat: [2, 6, 8, 14] },
  half_time: { kick: [0, 10], snare: [8], hat: [2, 4, 6, 12, 14] },
  breakcore: { kick: [0, 2, 8, 10], snare: [4, 6, 12, 14], hat: ODD_STEPS },
  footwork: { kick: [0, 3, 6, 8, 11, 14], snare: [4, 12], hat: [2, 6, 10, 14] },
  garage_two_step: { kick: [0, 6, 10], snare: [4, 12], hat: ODD_STEPS },
  hardcore: { kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15] },
};

/** Per-style arrangement rules on top of the step grid. */
export interface ChopStyleRules {
  /** Bars start from the break's own bar (jungle identity) instead of the class grid. */
  breakIdentity: boolean;
  /** Two half-time bars in the second half of each 8-bar phrase. */
  halfTimeSwitch: boolean;
  /** Bars of the 8-bar phrase that end in a 1/16 roll; bar 7 of the phrase always gets the accelerating roll. */
  rollBars: readonly number[];
  /** Stutter chance scale (1 = the jungle rule). */
  stutter: number;
  /** Kick steps the backbone keeps besides step 0 (hardcore's four-to-the-floor kick on three). */
  backboneKicks: readonly number[];
  /** Share of a step the odd 16ths are late. */
  swing: number;
}

const RULES_PLAIN: ChopStyleRules = { breakIdentity: false, halfTimeSwitch: false, rollBars: [3, 7], stutter: 1, backboneKicks: [0], swing: 0 };

export const CHOP_STYLE_RULES: Record<ChopStyle, ChopStyleRules> = {
  jungle: { ...RULES_PLAIN, breakIdentity: true, halfTimeSwitch: true },
  drum_and_bass: RULES_PLAIN,
  half_time: RULES_PLAIN,
  boom_bap: { ...RULES_PLAIN, swing: GROOVE_TEMPLATES.MPC60_Loose?.swing ?? 0 },
  breakcore: { ...RULES_PLAIN, breakIdentity: true, rollBars: [1, 3, 5, 7], stutter: 2 },
  footwork: RULES_PLAIN,
  // housegroove: hats swung to 56 against 50 = 0.12 of a step on the odd 16ths.
  garage_two_step: { ...RULES_PLAIN, swing: 0.12 },
  hardcore: { ...RULES_PLAIN, breakIdentity: true, backboneKicks: [0, 8] },
};

/** _mutate_chop_bar._BACKBONE_STEPS: the quarter notes no edit may move or remove. */
export const BACKBONE_STEPS: ReadonlySet<number> = new Set([0, 4, 8, 12]);

/** gen_bar_pairs: the steps a reversed snare may sit on, each swelling into a quarter note. */
export const REVERSE_SNARE_STEPS: readonly number[] = [3, 7, 11, 15];

/** chop_bar_triggers: every bar draws from its own stream, so a bar is stable when its neighbours change. */
export function chopBarStream(seed: number, bar: number): Lfsr {
  return new Lfsr(seed * 449 + bar);
}

/** Lanes of `chopSubStream`: 0-3 are the beats of the bar, 4 its fill decision, 5 its effect commands (gate, fade, sweep, pan). */
export const CHOP_FILL_LANE = 4;
export const CHOP_FX_LANE = 5;

/**
 * A stream of one beat of one bar (or of the bar's fill decision): a beat's draws never move
 * when its bar's other beats, the other bars or the pattern length change. The seed is hashed,
 * since the Lfsr's first draws from neighbouring seeds are alike.
 */
export function chopSubStream(seed: number, bar: number, lane: number): Lfsr {
  let h = Math.imul(seed * 449 + bar, 0x9E3779B1) ^ Math.imul(lane + 1, 0x85EBCA6B);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2C1B3C6D);
  h ^= h >>> 12;
  return new Lfsr(h);
}

/** gen_bar_pairs: pick from a pool, never the slice that just played (unless the pool has only that one). */
export function pickNoRepeat(pool: readonly number[], last: number, rnd: { next(): number }): number {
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
