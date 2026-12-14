/**
 * SID 303 knob performance: the six 303 knobs (cutoff, resonance, envelope modulation, decay, accent,
 * slide time) moved over a song, compiled to GoatTracker data. Like sid303.ts this is a compiler, not a
 * player: the result is filter-table rows, speed-table rows and pattern commands, so it plays in the
 * vendored GoatTracker playroutine and lives in saved .sng and exported .sid files.
 *
 * Three layers:
 *   1. gestures: "move this knob to X over N steps with this curve" (renderSid303Performance turns a
 *      gesture list into one knob set per sequencer step; a knob stays where the last gesture left it);
 *   2. generateSid303Performance: a seeded performer that picks gestures per phrase from a phrase
 *      state machine (introduce, develop, build, peak, release, reset);
 *   3. compileSid303Sweep: one filter program per note from the knob set at that step, selected with
 *      pattern command A (set filter pointer), and one speed-table row per slide time.
 *
 * What the SID and GoatTracker allow (thoughts/shared/research/2026-12-14-sid303-acid-sweeps.md):
 *   - a knob position is read once per note, at the note start. LMan's tunes do the same;
 *   - a slid-to note carries command 3 in its one command slot, so it cannot also pick a filter
 *     program: the filter keeps running the program of the note the slide started from (as on a 303,
 *     where a slide does not retrigger the envelope);
 *   - the filter table has 255 rows, so the knob positions are quantised until the programs fit.
 */
import { compileSid303, type Sid303Config, type Sid303Rows, type SidChipModel } from './sid303';

export type Sid303Knob = 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent' | 'slideTime';
export const SID303_KNOBS: readonly Sid303Knob[] = ['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'slideTime'];
export type Sid303Curve = 'linear' | 'smooth' | 'easeIn' | 'easeOut' | 'exp' | 'step';

/** One hand movement on one knob. Times are in sequencer steps. */
export interface Sid303Gesture {
  knob: Sid303Knob;
  start: number;
  length: number;
  /** Knob position reached on the last step (0..1). Ignored for a wobble. */
  to: number;
  curve: Sid303Curve;
  /** Start position; default is where the knob is. */
  from?: number;
  /** Wobble: the knob swings `depth` around where it is, `cycles` whole times, and ends where it began. */
  wobble?: { depth: number; cycles: number };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const CURVES: Record<Sid303Curve, (t: number) => number> = {
  linear: t => t,
  smooth: t => t * t * (3 - 2 * t),
  easeIn: t => t * t,
  easeOut: t => 1 - (1 - t) * (1 - t),
  exp: t => (Math.exp(4 * t) - 1) / (Math.exp(4) - 1),
  step: () => 1,
};

/** Knob set per step. Gestures on one knob apply in start order; a later one takes the knob over. */
export function renderSid303Performance(base: Sid303Config, gestures: Sid303Gesture[], steps: number): Sid303Config[] {
  const out = Array.from({ length: steps }, () => ({ ...base }));
  for (const knob of SID303_KNOBS) {
    const mine = gestures.filter(g => g.knob === knob).sort((a, b) => a.start - b.start);
    for (const g of mine) {
      const from = g.from ?? (g.start > 0 ? out[Math.min(steps, g.start) - 1][knob] : base[knob]);
      for (let s = Math.max(0, g.start); s < steps; s++) {
        const t = Math.min(1, (s - g.start + 1) / Math.max(1, g.length));
        out[s][knob] = clamp01(g.wobble
          ? from + (t < 1 ? g.wobble.depth * Math.sin(2 * Math.PI * g.wobble.cycles * t) : 0)
          : from + (g.to - from) * CURVES[g.curve](t));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Seeded performer
// ---------------------------------------------------------------------------------------------

export type Sid303PhraseState = 'introduce' | 'develop' | 'build' | 'peak' | 'release' | 'reset';
type Range = readonly [lo: number, hi: number];
/** The part of each knob's travel a performance uses, and how busy the hands are. */
export interface Sid303SweepPreset { cutoff: Range; resonance: Range; envMod: Range; decay: Range; accent: Range; slideTime: Range; /** gestures per phrase */ motion: number }

export const SID303_SWEEP_PRESETS = {
  /** Cutoff opens over the build, resonance stays high: the standard acid arc. */
  classic: { cutoff: [0, 0.45], resonance: [1, 1], envMod: [0.5, 0.9], decay: [0.15, 0.5], accent: [0.6, 1], slideTime: [0.1, 0.35], motion: 3 },
  /** Low, closed, slow: small cutoff travel, long decay. */
  deep: { cutoff: [0, 0.25], resonance: [0.4, 0.8], envMod: [0.3, 0.7], decay: [0.4, 0.7], accent: [0.2, 0.5], slideTime: [0.2, 0.6], motion: 1 },
  /** Wide open with full resonance and accent at the peak. */
  screaming: { cutoff: [0.1, 0.9], resonance: [0.9, 1], envMod: [0.7, 1], decay: [0.3, 0.6], accent: [0.6, 1], slideTime: [0.1, 0.3], motion: 3 },
  /** Short decay, deep envelope: every note a chirp. */
  percussive: { cutoff: [0.02, 0.4], resonance: [0.6, 1], envMod: [0.7, 1], decay: [0.05, 0.35], accent: [0.5, 1], slideTime: [0.05, 0.2], motion: 2 },
  /** Fast, wide, restless. */
  industrial: { cutoff: [0.05, 1], resonance: [0.5, 1], envMod: [0.2, 1], decay: [0.1, 0.5], accent: [0.4, 1], slideTime: [0, 0.5], motion: 4 },
} as const satisfies Record<string, Sid303SweepPreset>;
export type Sid303SweepPresetName = keyof typeof SID303_SWEEP_PRESETS;

/** mulberry32: small seeded generator, same seed gives the same performance. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far up each knob's range a phrase state plays. */
const INTENSITY: Record<Sid303PhraseState, number> = { introduce: 0.15, develop: 0.4, build: 0.75, peak: 1, release: 0.3, reset: 0 };
const NEXT: Record<Sid303PhraseState, Array<[Sid303PhraseState, number]>> = {
  introduce: [['develop', 3], ['build', 1]],
  develop: [['develop', 1], ['build', 3], ['peak', 1]],
  build: [['peak', 4], ['build', 1]],
  peak: [['release', 3], ['peak', 1]],
  release: [['develop', 2], ['build', 2], ['introduce', 1]],
  reset: [['introduce', 1]],
};
type Move = 'open' | 'fall' | 'resBuild' | 'resFall' | 'wobble' | 'scream' | 'chirp' | 'pump' | 'evolve' | 'random';
const MENU: Record<Sid303PhraseState, Array<[Move, number]>> = {
  introduce: [['evolve', 2], ['open', 2], ['wobble', 1]],
  develop: [['wobble', 2], ['open', 2], ['evolve', 2], ['pump', 1], ['resBuild', 1]],
  build: [['open', 4], ['resBuild', 2], ['chirp', 1], ['pump', 1]],
  peak: [['scream', 3], ['wobble', 2], ['chirp', 2], ['random', 1], ['pump', 1]],
  release: [['fall', 4], ['resFall', 2], ['evolve', 1]],
  reset: [],
};

export interface Sid303Performance { gestures: Sid303Gesture[]; states: Sid303PhraseState[] }

/**
 * A performance of `phrases` phrases of `phraseSteps` steps each. The first phrase introduces, the
 * last returns every knob to `base`, so the song loops without a jump in the sound.
 */
export function generateSid303Performance(base: Sid303Config, preset: Sid303SweepPreset, seed: number, phrases: number, phraseSteps = 32): Sid303Performance {
  const rnd = seeded(seed);
  const pick = <T,>(options: Array<[T, number]>): T => {
    let r = rnd() * options.reduce((sum, [, w]) => sum + w, 0);
    for (const [value, w] of options) { r -= w; if (r < 0) return value; }
    return options[options.length - 1][0];
  };
  const gestures: Sid303Gesture[] = [];
  const states: Sid303PhraseState[] = [];
  // A hand does not land on the same spot twice: small error on every target.
  const at = (knob: Sid303Knob, p: number) => clamp01(preset[knob][0] + (preset[knob][1] - preset[knob][0]) * clamp01(p) + (rnd() - 0.5) * 0.04);
  const move = (knob: Sid303Knob, start: number, length: number, to: number, curve: Sid303Curve) => {
    // Sometimes the hand goes past the target and comes back.
    if (length >= 8 && rnd() < 0.25) {
      const over = clamp01(to + (rnd() < 0.5 ? -0.05 : 0.05));
      gestures.push({ knob, start, length: length - 2, to: over, curve }, { knob, start: start + length - 2, length: 2, to, curve: 'smooth' });
    } else gestures.push({ knob, start, length, to, curve });
  };
  let state: Sid303PhraseState = 'introduce';
  for (let p = 0; p < phrases; p++) {
    if (p === phrases - 1 && phrases > 1) state = 'reset';
    else if (p === phrases - 2 && phrases > 3) state = 'release';
    states.push(state);
    const s0 = p * phraseSteps, level = INTENSITY[state];
    if (state === 'reset') {
      for (const knob of SID303_KNOBS) gestures.push({ knob, start: s0, length: phraseSteps - 4, to: base[knob], curve: 'smooth' });
    } else {
      const menu = [...MENU[state]];
      for (let n = 0; n < preset.motion && menu.length; n++) {
        const kind = pick(menu);
        menu.splice(menu.findIndex(([k]) => k === kind), 1); // two hands, two different moves
        const late = Math.floor(rnd() * 3); // hands do not start on the bar line
        const len = phraseSteps - late;
        switch (kind) {
          case 'open': move('cutoff', s0 + late, len, at('cutoff', level), pick<Sid303Curve>([['easeIn', 2], ['exp', 2], ['smooth', 1], ['linear', 1]])); break;
          case 'fall': move('cutoff', s0 + late, len, at('cutoff', level * 0.5), pick<Sid303Curve>([['easeOut', 3], ['smooth', 1]])); break;
          case 'resBuild': move('resonance', s0 + late, len, at('resonance', level + 0.2), 'linear'); break;
          case 'resFall': move('resonance', s0 + late, len, at('resonance', level), 'smooth'); break;
          case 'wobble': gestures.push({ knob: 'cutoff', start: s0 + late, length: len, to: 0, curve: 'linear', wobble: { depth: (0.04 + 0.1 * level) * (preset.cutoff[1] - preset.cutoff[0]) * 2, cycles: pick([[1, 1], [2, 2], [4, 2]]) } }); break;
          case 'scream': {
            const half = phraseSteps >> 1;
            move('resonance', s0 + late, half, at('resonance', 1), 'linear');
            move('cutoff', s0 + half, half, at('cutoff', 1), 'exp');
            move('envMod', s0 + half, half, at('envMod', 1), 'easeIn');
            break;
          }
          case 'chirp':
            move('decay', s0 + late, len >> 1, at('decay', 0), 'smooth');
            move('envMod', s0 + late, len >> 1, at('envMod', 1), 'smooth');
            move('accent', s0 + late, len, at('accent', level), 'linear');
            break;
          case 'pump': // up on every beat, falling back until the next
            for (let b = 0; b < phraseSteps; b += 4) {
              const low = at('cutoff', level * 0.6);
              gestures.push({ knob: 'cutoff', start: s0 + b, length: 1, to: at('cutoff', level + 0.25), curve: 'step' }, { knob: 'cutoff', start: s0 + b + 1, length: 3, to: low, curve: 'easeOut' });
            }
            break;
          case 'evolve':
            move('decay', s0 + late, len, at('decay', level + rnd() * 0.3), 'smooth');
            move('envMod', s0 + late, len, at('envMod', level + rnd() * 0.3), 'smooth');
            move('slideTime', s0 + late, len, at('slideTime', rnd()), 'smooth');
            break;
          case 'random': { // sample and hold: a new cutoff position every few steps
            const every = pick([[2, 1], [3, 1], [4, 2]]);
            for (let b = 0; b < phraseSteps; b += every) gestures.push({ knob: 'cutoff', start: s0 + b, length: 1, to: at('cutoff', level * (0.4 + 0.6 * rnd())), curve: 'step' });
            break;
          }
        }
      }
      // The accent knob follows the energy of the phrase.
      move('accent', s0, phraseSteps, at('accent', level), 'linear');
    }
    state = pick(NEXT[state]);
  }
  return { gestures, states };
}

// ---------------------------------------------------------------------------------------------
// Compiler to GoatTracker data
// ---------------------------------------------------------------------------------------------

export interface Sid303SweepNote { accent?: boolean; /** glide in from the previous note */ slide?: boolean }
export interface Sid303SweepCell {
  /** 0x0A = set filter pointer, 3 = tone portamento */
  command: number;
  data: number;
  /** For a new note: the filter control byte (resonance << 4 | routing) and the cutoff register at the note start. */
  ctrl?: number;
  peak?: number;
}
export interface Sid303SweepData {
  /** Rows for the filter table from row `filterStart` (jump targets inside are absolute). */
  filter: Sid303Rows;
  /** 16-bit tone portamento speeds for the speed table from row `speedStart`. */
  speeds: number[];
  /** Per step: the pattern command for that note, null where there is no note. */
  cells: Array<Sid303SweepCell | null>;
  /** Knob quantisation that made the programs fit: 1 = full register resolution. */
  quantise: number;
}
export interface Sid303SweepOptions {
  /** First free filter table row, 1-based, and how many rows may be used. */
  filterStart: number;
  maxFilterRows: number;
  /** First free speed table row, 1-based, and how many rows may be used. */
  speedStart: number;
  maxSpeedRows: number;
  model?: SidChipModel;
  voiceMask?: number;
  fps?: number;
}

/** Register resolution of each knob in the sid303.ts law (cutoff 0..64, depths 0..32), and enough steps for the rest. */
const LEVELS: Record<Sid303Knob, number> = { cutoff: 64, resonance: 16, envMod: 32, decay: 16, accent: 32, slideTime: 16 };
const QUANTISE = [1, 2, 3, 4, 6, 8, 12, 16];

/**
 * The envelope part of a compiled filter program (the rows after "set type" and "set cutoff") with
 * every absolute set-cutoff row turned into a one-frame relative step, so the same rows serve every
 * base cutoff. Empty when the program has no envelope.
 */
function relativeShape(program: Sid303Rows): Sid303Rows {
  const left: number[] = [], right: number[] = [];
  let value = program.right[1];
  for (let i = 2; i < program.left.length && program.left[i] !== 0xff; i++) {
    const l = program.left[i], r = program.right[i];
    if (l === 0) { left.push(1); right.push((r - value) & 0xff); value = r; }
    else { left.push(l); right.push(r); value += l * (r >= 0x80 ? r - 256 : r); }
  }
  if (left.length) { left.push(0xff); right.push(0x00); }
  return { left, right };
}

/**
 * Filter programs, slide speeds and pattern commands for a line played with one knob set per step.
 * A new note gets command A with its own three-row entry (filter type + resonance, cutoff at the
 * note start, jump) into an envelope shape shared by every note with the same depth and decay.
 * compileSid303 makes each program, so the knob laws stay in sid303.ts.
 */
export function compileSid303Sweep(knobs: Sid303Config[], notes: Array<Sid303SweepNote | null>, opt: Sid303SweepOptions): Sid303SweepData {
  for (const q of QUANTISE) {
    const shapes = new Map<string, Sid303Rows>(), entries = new Map<string, { ctrl: number; peak: number; shape: string }>(), speeds = new Map<number, number>();
    const plan = notes.map((note, i) => {
      if (!note) return null;
      const cfg = { ...knobs[i] };
      for (const knob of SID303_KNOBS) cfg[knob] = clamp01(Math.round((cfg[knob] * LEVELS[knob]) / q) * q / LEVELS[knob]);
      const patch = compileSid303(cfg, opt.model ?? 1, opt.voiceMask ?? 1, opt.fps ?? 50);
      if (note.slide) {
        if (!speeds.has(patch.slideSpeed)) speeds.set(patch.slideSpeed, speeds.size);
        return { speed: patch.slideSpeed };
      }
      const program = patch.voices[note.accent ? 1 : 0].filter;
      const shape = relativeShape(program);
      const shapeKey = shape.left.map((l, r) => `${l}:${shape.right[r]}`).join(' ');
      if (shapeKey) shapes.set(shapeKey, shape);
      const entry = { ctrl: program.right[0], peak: program.right[1], shape: shapeKey };
      const entryKey = `${entry.ctrl} ${entry.peak} ${shapeKey}`;
      entries.set(entryKey, entry);
      return { entryKey, ...entry };
    });
    const shapeRows = [...shapes.values()].reduce((n, s) => n + s.left.length, 0);
    if (shapeRows + entries.size * 3 > opt.maxFilterRows || speeds.size > opt.maxSpeedRows) continue;
    const filter: Sid303Rows = { left: [], right: [] };
    const shapeAt = new Map<string, number>([['', 0]]); // no envelope: the entry's jump stops the program
    for (const [key, s] of shapes) { shapeAt.set(key, opt.filterStart + filter.left.length); filter.left.push(...s.left); filter.right.push(...s.right); }
    const entryAt = new Map<string, number>();
    for (const [key, e] of entries) {
      entryAt.set(key, opt.filterStart + filter.left.length);
      filter.left.push(0x90, 0x00, 0xff); filter.right.push(e.ctrl, e.peak, shapeAt.get(e.shape)!);
    }
    return {
      filter, quantise: q,
      speeds: [...speeds.keys()],
      cells: plan.map(p => !p ? null : 'speed' in p
        ? { command: 3, data: opt.speedStart + speeds.get(p.speed!)! }
        : { command: 0x0a, data: entryAt.get(p.entryKey)!, ctrl: p.ctrl, peak: p.peak }),
    };
  }
  throw new Error('SID 303 sweep does not fit the GoatTracker filter or speed table');
}
