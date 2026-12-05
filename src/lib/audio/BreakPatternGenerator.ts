/**
 * BreakPatternGenerator - chopped drum arrangements from a sliced break.
 *
 * Pure: annotated slices in, events out; `chopEventsToCells` turns the events into
 * tracker cells. Deterministic for a seed. The chop rules (style grids, backbone,
 * density bias, reverse steps, per-bar streams) are the softsynth's, imported from
 * engine/uprough; nothing is copied here.
 *
 * Jungle keeps the break's identity: every bar starts as a bar of the break at its
 * own steps and is then edited (offset re-order, stutter, reversed snare, half-time
 * switch-up, rolls into bar 4 and bar 8), in the manner of tracker Amen edits.
 */

import type { AnnotatedBeatSlice } from '../../types/beatSlicer';
import type { Pattern } from '../../types/tracker';
import { stepAccent, type Lfsr } from '../../engine/uprough/hitPlacement';
import { xmVolToFurnace } from '../import/furnaceEditorCells';
import {
  BACKBONE_STEPS, CHOP_FILL_LANE, CHOP_FX_LANE, CHOP_STYLE_RULES, CHOP_STYLE_STEPS, REVERSE_SNARE_STEPS, chopBarStream, chopSubStream,
  densityBias, pickNoRepeat,
  type ChopStyle, type HitClass,
} from '../../engine/uprough/chopRules';

export type { ChopStyle };

export interface ChopOptions {
  style: ChopStyle;
  /** Bars to write (8 or 16). */
  bars: number;
  seed: number;
  /** 0-1; 0.5 leaves the hit count as the break plays it. */
  density: number;
  /** 0-1; 0 loops the break with only the bar-4 and bar-8 fills. */
  variation: number;
  /** 'instruments' (default): one instrument per slice. 'offset': every hit plays the break with 9xx. */
  sliceMethod?: 'instruments' | 'offset';
  // Fill controls. Unset = the Round 1 rule (rolls 1, stutter and reverses follow variation,
  // half-time switch on above variation 0.3), so old seeds keep their pattern.
  /** 0-1: share of each fill roll that plays (its last steps). */
  rolls?: number;
  /** 0-1: chance of the one reversed snare on the second bar of each four. */
  reverses?: number;
  /** 0-1: chance of a stuttered slice per bar. */
  stutter?: number;
  /** Two half-time bars in the second half of each phrase (styles that have the switch). */
  halfTimeSwitch?: boolean;
  // Pitch tricks, 0-1 each, default 0 (off).
  /** Chance per snare hit of playing a fifth lower (typed note). */
  pitchDown?: number;
  /** Chance per phrase that its last hit slides down (2xx). */
  pitchDrop?: number;
  /** Chance per bar of a time-stretch stutter: short hits stepping through one slice (9xx on the source). */
  stretch?: number;
  // Effect commands, 0-1 each, default 0 (off). They draw from their own stream (CHOP_FX_LANE), so the hits of a seed stay as they were.
  /** Chance per roll, stutter or tight hit of a short gate (note cut); higher gates shorter. */
  gate?: number;
  /** Chance per long hit of a fade-out tail, and per reversed hit of a fade-in (volume slide). */
  fade?: number;
  /** Chance per roll of a pitch sweep across it (portamento up or down); higher sweeps faster. */
  sweep?: number;
  /** Width of a per-hit pan position around the centre: 0 none, 1 full left to full right. */
  pan?: number;
  /** Kick, snare and hats on three channels from the cursor channel. */
  splitChannels?: boolean;
  /**
   * 0-1, how far every bar drifts from the break (UI "Variation"): 0 plays the break's own bars in
   * order, 1 re-orders and mutates every step off the quarter notes. Each beat draws from its own
   * stream. Unset = the Round 1 rule (`variation` mutates the odd bars).
   */
  drift?: number;
  /** 0-1, how often a bar ends in a fill: 0 never, 1 every phrase end and mid-phrase and often between. Unset = the style's roll bars. */
  fillFrequency?: number;
  /**
   * Events kept through a reroll (the Generate lock grid). A lock replaces the generated hit at its
   * step, except on a backbone step whose hit class it does not match (kick on the backbone kicks,
   * snare on two and four, or three in half-time): the backbone rule wins there.
   */
  locked?: ChopEvent[];
  /**
   * Most distinct slices the events may use (16 for the Up Rough demo system 4k tier, whose step keeps
   * a 4-bit slice index). Unset = no cap. See `capChopSlices`; the events keep their source indices.
   */
  maxSlices?: number;
}

/** Character presets of the Generate section: drift, fill frequency and the fill knobs together. */
export type ChopCharacter = 'faithful' | 'loose' | 'wild' | 'mangled';
type CharacterValues = Required<Pick<ChopOptions,
  'drift' | 'fillFrequency' | 'rolls' | 'reverses' | 'stutter' | 'halfTimeSwitch' | 'pitchDown' | 'pitchDrop' | 'stretch'>>;

export const CHOP_CHARACTERS: Record<ChopCharacter, CharacterValues> = {
  faithful: { drift: 0.1, fillFrequency: 0.15, rolls: 0.5, reverses: 0, stutter: 0, halfTimeSwitch: false, pitchDown: 0, pitchDrop: 0, stretch: 0 },
  loose: { drift: 0.35, fillFrequency: 0.4, rolls: 0.75, reverses: 0.3, stutter: 0.3, halfTimeSwitch: false, pitchDown: 0.1, pitchDrop: 0.2, stretch: 0.1 },
  wild: { drift: 0.65, fillFrequency: 0.7, rolls: 1, reverses: 0.6, stutter: 0.6, halfTimeSwitch: true, pitchDown: 0.25, pitchDrop: 0.5, stretch: 0.3 },
  mangled: { drift: 1, fillFrequency: 1, rolls: 1, reverses: 1, stutter: 1, halfTimeSwitch: true, pitchDown: 0.5, pitchDrop: 1, stretch: 0.7 },
};

/** Options with a character applied; `variation` follows drift so the unset fill rules agree with it. */
export function withChopCharacter(options: ChopOptions, character: ChopCharacter): ChopOptions {
  const values = CHOP_CHARACTERS[character];
  return { ...options, ...values, variation: values.drift };
}

/** The character whose values the options hold, or 'custom' once a knob has moved off them. */
export function chopCharacterOf(options: ChopOptions): ChopCharacter | 'custom' {
  const match = (Object.keys(CHOP_CHARACTERS) as ChopCharacter[]).find((c) =>
    (Object.entries(CHOP_CHARACTERS[c]) as [keyof CharacterValues, number | boolean][]).every(([k, v]) => options[k] === v));
  return match ?? 'custom';
}

export const DEFAULT_CHOP_OPTIONS: ChopOptions = { style: 'jungle', bars: 8, seed: 1, density: 0.5, variation: 0.6 };

export interface ChopEvent {
  bar: number;
  step: number;
  /** Index into the slices the pattern was generated from. */
  slice: number;
  reverse: boolean;
  /** Semitones above the slice's own pitch (rolls rise). */
  pitch: number;
  /** 0-1 */
  velocity: number;
  /** Play the hit twice inside its step (a 1/32). */
  retrig: boolean;
  /** Share of a step the hit is late (swing). */
  delay: number;
  /** Portamento down (2xx parameter) from this hit to the end of its bar. */
  slide?: number;
  /** Time-stretch hit: starts this share (0-1) into its slice, on the source sample with 9xx. */
  stretch?: number;
  /** Note cut this share (0-1) of a row after the hit starts (gate). */
  gate?: number;
  /** Volume slide from this hit to the next: 'out' fades down, 'in' fades up. */
  fade?: 'in' | 'out';
  /** Portamento per tick across the hit and its empty rows: > 0 up (1xx), < 0 down (2xx). */
  sweep?: number;
  /** Pan position, 0 left, 0x80 centre, 0xFF right. */
  pan?: number;
}

/** Semitones a pitched-down snare drops (a fifth). */
export const PITCH_DOWN_SEMITONES = -5;
/** 2xx parameter of the phrase-end pitch drop (one semitone per tick in XM linear frequency mode). */
export const PITCH_DROP_SLIDE = 0x10;

type Hit = Omit<ChopEvent, 'bar' | 'step'>;
type Bar = (Hit | null)[];

function hit(slice: number, step: number, level = 0.94): Hit {
  return { slice, reverse: false, pitch: 0, velocity: Math.min(1, level * stepAccent(step)), retrig: false, delay: 0 };
}

/** The slice fields the generator reads; a stored chop region keeps exactly these. */
export type ChopSlice = Pick<AnnotatedBeatSlice, 'bar' | 'step' | 'hitClass' | 'amp'>;

export function generateChopPattern(
  slices: readonly ChopSlice[], sourceBars: number, options: ChopOptions,
): ChopEvent[] {
  if (slices.length === 0) return [];
  const { style, seed, density, variation } = options;
  const all = slices.map((_, i) => i);
  const louderFirst = (a: number, b: number) => slices[b].amp - slices[a].amp;
  // Never-empty pools: a break without a class lends its nearest neighbour.
  const pool = (hitClass: HitClass, fallback: readonly number[]): number[] => {
    const found = all.filter((i) => slices[i].hitClass === hitClass).sort(louderFirst);
    return found.length > 0 ? found : [...fallback];
  };
  const snares = pool('snare', all);
  const kicks = pool('kick', all);
  const hats = pool('hat', all);
  const ghosts = pool('ghost', hats);
  const pools: Record<HitClass, number[]> = { kick: kicks, snare: snares, hat: hats, ghost: ghosts };
  const isClass = (cell: Hit | null, hitClass: HitClass) => cell !== null && slices[cell.slice].hitClass === hitClass;
  // A fractional or short loop (0.75, 4.5, 7/8 bars) still has its slices on bars 0 .. ceil - 1.
  const srcBars = Math.max(1, Math.ceil(sourceBars) || 1);

  /** One bar of the break at its own steps; the louder slice wins a shared step. */
  const sourceBar = (bar: number): Bar => {
    const grid: Bar = new Array<Hit | null>(16).fill(null);
    for (const i of [...all].sort(louderFirst).reverse()) {
      if (slices[i].bar === bar) grid[slices[i].step] = hit(i, slices[i].step);
    }
    return grid;
  };

  const classGrid = (gridStyle: ChopStyle, rnd: Lfsr): Bar => {
    const grid: Bar = new Array<Hit | null>(16).fill(null);
    const steps = CHOP_STYLE_STEPS[gridStyle];
    let last = -1;
    const place = (at: readonly number[], from: readonly number[]) => {
      for (const step of at) { last = pickNoRepeat(from, last, rnd); grid[step] = hit(last, step); }
    };
    place(steps.hat, hats);
    place(steps.snare, snares);
    place(steps.kick, kicks);
    return grid;
  };

  const rules = CHOP_STYLE_RULES[style];
  const { swing } = rules;

  /**
   * Drift: each step off the quarter notes changes when its threshold draw is under `drift`, so a
   * higher drift only adds changed steps. A step's draws and its change come from its beat's own
   * stream and read only that beat and the break, never the knob, so a beat is stable alone.
   */
  const breakBars = Array.from({ length: srcBars }, (_, b) => sourceBar(b));
  const driftBar = (grid: Bar, bar: number, gridStyle: ChopStyle) => {
    const drift = options.drift ?? 0;
    const steps = CHOP_STYLE_STEPS[gridStyle];
    for (let beat = 0; beat < 4; beat++) {
      const r = chopSubStream(seed, bar, beat);
      for (let i = 0; i < 4; i++) {
        const step = beat * 4 + i;
        const [u, op, a, b] = [r.next(), r.next(), r.next(), r.next()];
        if (BACKBONE_STEPS.has(step) || u >= drift) continue;
        const cell = grid[step];
        const fixed = { next: () => a };
        if (op < 0.4) {
          // Re-order: this step's place in another beat of another bar of the break.
          const from = breakBars[Math.min(srcBars - 1, Math.floor(a * srcBars))][Math.min(3, Math.floor(b * 4)) * 4 + i];
          grid[step] = from ? hit(from.slice, step) : null;
        } else if (op < 0.65) {
          // Toward the style: its class grid's hit (or rest) at this step.
          const at: HitClass | null = steps.kick.includes(step) ? 'kick' : steps.snare.includes(step) ? 'snare' : steps.hat.includes(step) ? 'hat' : null;
          grid[step] = at ? hit(pickNoRepeat(pools[at], cell?.slice ?? -1, fixed), step) : null;
        } else if (op < 0.85) {
          // Another slice of the same class, or a ghost on a rest.
          grid[step] = cell
            ? hit(pickNoRepeat(pools[slices[cell.slice].hitClass], cell.slice, fixed), step)
            : hit(pickNoRepeat(ghosts, -1, fixed), step, 0.6);
        } else {
          grid[step] = cell ? null : hit(pickNoRepeat(ghosts, -1, fixed), step, 0.6);
        }
      }
    }
  };

  /** Fill frequency: phrase ends reach first, then mid-phrase, then the odd and even bars; one draw per bar from its fill stream. */
  const fillsAt = (bar: number, phrase: number, frequency: number): boolean => {
    const reach = phrase === 7 ? 2 : phrase === 3 || rules.rollBars.includes(phrase) ? 1.5 : phrase % 2 === 1 ? 0.6 : 0.3;
    return frequency > 0 && chopSubStream(seed, bar, CHOP_FILL_LANE).next() < frequency * reach;
  };
  const switchOn = options.halfTimeSwitch ?? variation > 0.3;
  const stutter = options.stutter ?? variation;
  const reverses = options.reverses ?? variation;
  const rolls = options.rolls ?? 1;
  const { pitchDown = 0, pitchDrop = 0, stretch = 0, gate = 0, fade = 0, sweep = 0, pan = 0 } = options;
  const events: ChopEvent[] = [];

  for (let bar = 0; bar < options.bars; bar++) {
    const rnd = chopBarStream(seed, bar);
    const phrase = bar % 8;
    const halfTime = style === 'half_time' || (rules.halfTimeSwitch && switchOn && (phrase === 4 || phrase === 5));
    const own = sourceBar(bar % srcBars);
    let grid: Bar;
    if (halfTime) grid = classGrid('half_time', rnd);
    // A break whose slices do not sit on its bars (grid slices, one-shots) falls back to the class grid.
    // With drift set, every style starts from the break's own bar (drift 0 = the break in order) and drifts toward its grid.
    else if ((rules.breakIdentity || options.drift !== undefined) && own.filter(Boolean).length >= 4) grid = own;
    else grid = classGrid(style, rnd);

    if (options.drift !== undefined) driftBar(grid, bar, halfTime ? 'half_time' : style);
    else if (variation > 0 && bar % 2 === 1 && !halfTime) {
      // Offset re-order: one beat of the bar is replaced by another beat of the break.
      if (rnd.next() < variation) {
        const target = 1 + Math.min(2, Math.floor(rnd.next() * 3));
        const from = sourceBar(Math.min(srcBars - 1, Math.floor(rnd.next() * srcBars)));
        const beat = Math.min(3, Math.floor(rnd.next() * 4));
        for (let i = 0; i < 4; i++) {
          const cell = from[beat * 4 + i];
          grid[target * 4 + i] = cell ? hit(cell.slice, target * 4 + i) : null;
        }
      }
      // Seeded mutations off the backbone: replace by class, add, remove, swap neighbours.
      for (let n = Math.round(variation * 3); n > 0; n--) {
        const step = 1 + Math.min(14, Math.floor(rnd.next() * 15));
        const op = Math.min(3, Math.floor(rnd.next() * 4));
        if (BACKBONE_STEPS.has(step)) continue;
        const cell = grid[step];
        if (op === 0 && cell) grid[step] = hit(pickNoRepeat(pools[slices[cell.slice].hitClass], cell.slice, rnd), step);
        else if (op === 1 && !cell) grid[step] = hit(pickNoRepeat(ghosts, -1, rnd), step, 0.6);
        else if (op === 2) grid[step] = null;
        else if (op === 3 && step < 15 && !BACKBONE_STEPS.has(step + 1)) {
          const next = grid[step + 1];
          grid[step + 1] = cell ? hit(cell.slice, step + 1) : null;
          grid[step] = next ? hit(next.slice, step) : null;
        }
      }
    }

    // Stutter: a slice repeats on the next free step.
    if (rnd.next() < stutter * 0.4 * rules.stutter) {
      const free = Array.from({ length: 15 }, (_, step) => step)
        .filter((step) => grid[step] && !grid[step + 1] && !BACKBONE_STEPS.has(step + 1));
      if (free.length > 0) {
        const step = free[Math.min(free.length - 1, Math.floor(rnd.next() * free.length))];
        grid[step + 1] = { ...hit(grid[step]!.slice, step + 1), velocity: grid[step]!.velocity * 0.85 };
      }
    }

    for (let step = 0; step < 16; step++) {
      const bias = densityBias(density, grid[step] !== null, step, rnd);
      if (bias === 'ghost') grid[step] = hit(pickNoRepeat(ghosts, grid[step - 1]?.slice ?? -1, rnd), step, 0.55);
      else if (bias === 'rest') grid[step] = null;
    }

    // One reversed snare swelling into a quarter note, on the second bar of each four.
    if (reverses > 0 && bar % 4 === 1 && rnd.next() < 0.4 + reverses) {
      const step = REVERSE_SNARE_STEPS[Math.min(3, Math.floor(rnd.next() * 4))];
      grid[step] = { ...hit(snares[0], step, 0.8), reverse: true };
    }

    // Backbone: kick on one, snare on two and four (half-time: snare on three).
    for (const step of rules.backboneKicks) if (!isClass(grid[step], 'kick')) grid[step] = hit(kicks[0], step);
    for (const step of halfTime ? [8] : [4, 12]) {
      if (!isClass(grid[step], 'snare')) grid[step] = hit(snares[0], step);
    }

    // Fills: a 1/16 roll into bar 4, an accelerating roll (1/8, 1/16, 1/32) into bar 8; pitch rises per hit.
    const fills = options.fillFrequency === undefined ? phrase === 7 || rules.rollBars.includes(phrase) : fillsAt(bar, phrase, options.fillFrequency);
    const fullRoll = !fills ? [] : phrase === 7 ? [8, 10, 12, 13, 14, 15] : [12, 13, 14, 15];
    const roll = fullRoll.slice(fullRoll.length - Math.round(rolls * fullRoll.length));
    if (phrase === 7 && fills && roll.length === fullRoll.length) grid[9] = grid[11] = null;
    roll.forEach((step, i) => {
      grid[step] = {
        slice: snares[0], reverse: false, pitch: i, retrig: step >= 14, delay: 0,
        velocity: Math.min(1, 1 - 0.08 * (roll.length - 1 - i)),
      };
    });

    // Pitch tricks draw after every fill rule, so the fills of a seed stay as they were.
    const inRoll = (step: number) => roll.includes(step);
    if (pitchDown > 0) {
      grid.forEach((cell, step) => {
        if (cell && !cell.reverse && !inRoll(step) && (isClass(cell, 'snare') || isClass(cell, 'ghost'))
          && rnd.next() < pitchDown) cell.pitch = PITCH_DOWN_SEMITONES;
      });
    }
    if (stretch > 0 && rnd.next() < stretch) {
      // A run of up to four hits stepping a quarter further into one slice each step.
      const starts = Array.from({ length: 15 }, (_, step) => step).filter((step) => {
        const cell = grid[step];
        return cell && !cell.reverse && !inRoll(step) && !inRoll(step + 1) && !grid[step + 1] && !BACKBONE_STEPS.has(step + 1);
      });
      if (starts.length > 0) {
        const step = starts[Math.min(starts.length - 1, Math.floor(rnd.next() * starts.length))];
        const base = grid[step]!;
        for (let k = 1; k < 4; k++) {
          const at = step + k;
          if (at > 15 || grid[at] || BACKBONE_STEPS.has(at) || inRoll(at)) break;
          grid[at] = { ...hit(base.slice, at), pitch: base.pitch, velocity: base.velocity * (1 - 0.1 * k), stretch: k / 4 };
        }
      }
    }
    if (pitchDrop > 0 && phrase === 7 && rnd.next() < pitchDrop) {
      let last = 15;
      while (last >= 0 && !grid[last]) last--;
      if (last >= 0) grid[last] = { ...grid[last]!, retrig: false, slide: PITCH_DROP_SLIDE };
    }
    if (gate > 0 || fade > 0 || sweep > 0 || pan > 0) {
      addEffectCommands(grid, roll, { gate, fade, sweep, pan }, chopSubStream(seed, bar, CHOP_FX_LANE));
    }

    const backboneSnares = halfTime ? [8] : [4, 12];
    const locks = (options.locked ?? []).filter((e) => e.bar === bar && slices[e.slice]
      && (!rules.backboneKicks.includes(e.step) || slices[e.slice].hitClass === 'kick')
      && (!backboneSnares.includes(e.step) || slices[e.slice].hitClass === 'snare'));
    const lockedSteps = new Set(locks.map((e) => e.step));
    grid.forEach((cell, step) => {
      if (lockedSteps.has(step)) return;
      // Slide and stretch hits own the one effect column XM plays, so they take no swing delay.
      const swung = step % 2 === 1 && !cell?.retrig && cell?.slide === undefined && cell?.stretch === undefined;
      if (cell) events.push({ bar, step, ...cell, delay: swung ? swing : 0 });
    });
    if (locks.length > 0) {
      const start = events.findIndex((e) => e.bar === bar);
      const barEvents = [...events.splice(start < 0 ? events.length : start), ...locks.map((e) => ({ ...e }))];
      events.push(...barEvents.sort((a, b) => a.step - b.step));
    }
  }
  if (options.maxSlices !== undefined && options.maxSlices >= 1) {
    // A post-pass, so the draws of a seed stay as they were.
    const remap = capChopSlices(slices, options.maxSlices);
    for (const e of events) e.slice = remap[e.slice] ?? e.slice;
  }
  return events;
}

const CAP_CLASSES: readonly HitClass[] = ['kick', 'snare', 'hat', 'ghost'];

/**
 * The slice each slice plays under a cap of `maxSlices` distinct slices (identity when the break has
 * no more). Kept: round robin over kick, snare, hat, ghost, each class loudest first (amp desc, then
 * lower index), until `maxSlices` are kept. A dropped slice plays the loudest kept slice of its class,
 * else the kept slice nearest in break position (bar * 16 + step), the lower index on a tie.
 */
export function capChopSlices(slices: readonly ChopSlice[], maxSlices: number): number[] {
  const all = slices.map((_, i) => i);
  if (slices.length <= maxSlices) return all;
  const byClass = CAP_CLASSES.map((c) => all.filter((i) => slices[i].hitClass === c)
    .sort((a, b) => slices[b].amp - slices[a].amp || a - b));
  const kept: number[] = [];
  for (let round = 0; kept.length < maxSlices && byClass.some((l) => round < l.length); round++) {
    for (const list of byClass) if (round < list.length && kept.length < maxSlices) kept.push(list[round]);
  }
  const keep = new Set(kept);
  const pos = (i: number) => slices[i].bar * 16 + slices[i].step;
  return all.map((i) => {
    if (keep.has(i)) return i;
    const same = byClass[CAP_CLASSES.indexOf(slices[i].hitClass)]?.find((k) => keep.has(k));
    if (same !== undefined) return same;
    return kept.reduce((best, k) => {
      const d = Math.abs(pos(k) - pos(i)), bd = Math.abs(pos(best) - pos(i));
      return d < bd || (d === bd && k < best) ? k : best;
    });
  });
}

/**
 * The effect commands of one bar's hits: a gate on roll, stutter (same slice as the step before) and
 * tight hits (next step taken); a fade-out on hits with three or more steps before the next, a fade-in
 * (at half velocity) on reversed hits; one sweep direction for the whole roll; a pan on every hit.
 */
function addEffectCommands(grid: Bar, roll: readonly number[], amounts: { gate: number; fade: number; sweep: number; pan: number }, rnd: Lfsr): void {
  const { gate, fade, sweep, pan } = amounts;
  const sweepRoll = sweep > 0 && roll.length > 1 && rnd.next() < sweep;
  const sweepParam = Math.max(1, Math.round(sweep * 8)) * (rnd.next() < 0.5 ? 1 : -1);
  grid.forEach((cell, step) => {
    if (!cell) return;
    const inRoll = roll.includes(step);
    let next = step + 1;
    while (next < 16 && !grid[next]) next++;
    if (sweepRoll && inRoll) cell.sweep = sweepParam;
    const stutter = step > 0 && grid[step - 1]?.slice === cell.slice;
    // A slide hit keeps sounding to the end of its bar, so it takes no gate.
    if (gate > 0 && cell.slide === undefined && (inRoll || stutter || next === step + 1) && rnd.next() < gate) cell.gate = 0.75 - 0.5 * gate;
    if (fade > 0 && (cell.reverse || next - step >= 3) && rnd.next() < fade) {
      cell.fade = cell.reverse ? 'in' : 'out';
      if (cell.reverse) cell.velocity *= 0.5;
    }
    if (pan > 0) cell.pan = Math.max(0, Math.min(0xFF, Math.round(0x80 + (rnd.next() * 2 - 1) * pan * 0x7F)));
  });
}

/** The cell fields the generator writes; the shape `setCell` takes. */
export interface ChopCell { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2?: number; eff2?: number; effTyp3?: number; eff3?: number; effTyp4?: number; eff4?: number }

export interface ChopCellOptions {
  bars: number;
  /** Instrument id per slice index. */
  instrumentIds: readonly number[];
  /** Instrument id that plays a slice backwards, per slice index; a slice without one plays forwards. */
  reverseInstrumentIds: ReadonlyMap<number, number>;
  /** XM note number (1-96) the slice instruments play at their own pitch. */
  baseNote: number;
  /** Song speed in ticks per row. */
  speed: number;
  /** The song is a Furnace song: retrigger and delay are written as Furnace effects (chopEffects). */
  furnaceEffects?: boolean;
  /** The tracker format the gate, fade, sweep and pan codes are written for (absent = 'xm'); a Furnace song uses 'furnace'. */
  effectFormat?: ChopTrackerFormat;
  /** Furnace song: the lane's chip scale for fade and sweep amounts (absent = the tracker amounts, as before). */
  furnaceScale?: FurnaceChopScale;
  /**
   * Sample offset mode: a slice with an entry in `offsets` plays `instrument` (the whole break) with
   * 9xx = its offset, and is cut (ECx) where its slice ends when no hit follows before then.
   * `sliceRows` is each slice's length in rows. Reverse hits and slices without an offset keep their
   * slice instruments. `segments` ([first slice, instrument] pairs) splits a break longer than one
   * 9xx range: a slice plays the last segment instrument whose first slice is at or before it, with
   * its offset relative to that segment. Without `segments`, every slice plays `instrument`.
   * `effTyp` is the effect code that carries the offset (TRACKER_SAMPLE_OFFSET when absent).
   */
  sampleOffset?: { instrument: number; offsets: ReadonlyMap<number, number>; sliceRows: readonly number[]; segments?: readonly (readonly [number, number])[]; effTyp?: number };
  /**
   * Time-stretch hits play `instrument` (the whole break) with 9xx at their point inside the slice;
   * `starts` and `lengths` are each slice's start and length in sample frames. Without it, or past
   * the 9xx range, a stretch hit plays its slice like any hit.
   */
  stretchSource?: { instrument: number; starts: readonly number[]; lengths: readonly number[] };
}

const EFFECT_PORTA_DOWN = 0x02;
const EFFECT_EXTENDED = 0x0E;
/** Tracker 9xx: play from xx * 256 frames. */
export const TRACKER_SAMPLE_OFFSET = 0x09;
/**
 * Furnace "set sample position" codes, each with xx = position / 256 like 9xx
 * (furnace-wasm/common/FurnaceSequencer.cpp, case 0x90..0x9f). A song with the old sample offset
 * compat flag reads 9xxx as position xxx * 256, so 90xx is xx * 256. Without the flag 90xx / 91xx /
 * 92xx set byte 0 / 1 / 2 of the channel's position and the row plays from it, so 91xx is xx * 256.
 * Every 91xx hit writes 92xx (byte 2) in the third column: sampleOff is set only in the channel
 * constructor (furnace engine.h:372) and never on note-on, and 91xx / 92xx replace one byte each
 * (playback.cpp:1327-1328, sent at row end :1641), so a 92xx from an earlier hit or typed by hand stays.
 * shortcut: 91xx keeps byte 0 as it is; the chop never writes 90xx in this mode, so only a hand-typed
 * 90xx on the channel moves the start (by under 256 frames); write 9000 too if that bites.
 */
export const FURNACE_SAMPLE_POS_OLD = 0x90;
export const FURNACE_SAMPLE_POS = 0x91;
export const FURNACE_SAMPLE_POS_HIGH = 0x92;

/**
 * The most 256-frame steps one hit reaches with `effTyp`: 91xx + 92xx reach 0xFFFF steps; old-mode 9Nxx
 * reaches 0xFFF, its code's low nibble being bits 8-11 (furnace playback.cpp:1323). Tracker 9xx stays at 0xFF.
 */
export function maxSampleOffset(effTyp: number): number {
  return effTyp === FURNACE_SAMPLE_POS ? 0xFFFF : effTyp === FURNACE_SAMPLE_POS_OLD ? 0xFFF : 0xFF;
}

/** The code one hit writes: old mode puts bits 8-11 of the offset in the code's low nibble (9Nxx). */
export function offsetEffectCode(effTyp: number, offset: number): number {
  return effTyp === FURNACE_SAMPLE_POS_OLD ? FURNACE_SAMPLE_POS_OLD | (offset >> 8) : effTyp;
}

/** True when the hits write 92xx beside 91xx: always for 91xx, since byte 2 persists (see FURNACE_SAMPLE_POS). */
export function furnaceOffsetHigh(effTyp: number): boolean {
  return effTyp === FURNACE_SAMPLE_POS;
}

/** Sets a hit's offset fields: column 1 holds the code and byte 1, column 3 the 92xx byte 2 when `high`. */
export function setOffsetEffect(cell: { effTyp: number; eff: number; effTyp3?: number; eff3?: number }, effTyp: number, offset: number, high: boolean): void {
  cell.effTyp = offsetEffectCode(effTyp, offset);
  cell.eff = offset & 0xFF;
  if (high) { cell.effTyp3 = FURNACE_SAMPLE_POS_HIGH; cell.eff3 = offset >> 8; }
}
/** 9xx moves the start in 256-frame steps, up to xx = 0xFF. */
export const SAMPLE_OFFSET_UNIT = 256;

/**
 * The 9xx parameter per slice index: the slice start in the sample's own frames (`frameRatio` =
 * sample rate / analysed buffer rate), rounded to the 256-frame grid 9xx can reach. A slice
 * starting past 0xFF * 256 frames has no entry (no 9xx reaches it).
 */
export function sliceOffsets(slices: readonly { startFrame: number }[], frameRatio = 1): Map<number, number> {
  const offsets = new Map<number, number>();
  slices.forEach((slice, i) => {
    const offset = Math.round(slice.startFrame * frameRatio / SAMPLE_OFFSET_UNIT);
    if (offset <= 0xFF) offsets.set(i, offset);
  });
  return offsets;
}

/**
 * Splits a break into the fewest 9xx segments so every slice gets an offset. Segment 0 is the
 * source itself (frame 0, offsets scaled by `frameRatio`). When a slice lies past 0xFF * 256
 * frames from its segment's start, a new segment starts at that slice's start; its instrument is
 * cut from the analysed buffer, so offsets inside it are in buffer frames (ratio 1; a Furnace voice's
 * segment keeps the voice's PCM rate, so its caller passes `segmentRatio`). A break that
 * fits in one 9xx range returns one segment and the same offsets as `sliceOffsets`.
 */
export function sliceOffsetSegments(
  slices: readonly { startFrame: number }[], frameRatio = 1, segmentRatio = 1, max = 0xFF,
): { offsets: Map<number, number>; segments: { firstSlice: number; startFrame: number }[] } {
  const offsets = new Map<number, number>();
  const segments = [{ firstSlice: 0, startFrame: 0 }];
  slices.forEach((slice, i) => {
    let seg = segments[segments.length - 1]!;
    const ratio = segments.length === 1 ? frameRatio : segmentRatio;
    let offset = Math.round((slice.startFrame - seg.startFrame) * ratio / SAMPLE_OFFSET_UNIT);
    if (offset > max) {
      seg = { firstSlice: i, startFrame: slice.startFrame };
      segments.push(seg);
      offset = 0;
    }
    offsets.set(i, offset);
  });
  return { offsets, segments };
}

/** The instrument a 9xx slice plays: the last segment starting at or before it, else `source`. */
export function chopSegmentInstrument(
  segments: readonly (readonly [number, number])[] | undefined, slice: number, source: number,
): number {
  let instrument = source;
  for (const [first, id] of segments ?? []) if (first <= slice) instrument = id;
  return instrument;
}

/** The E9x retrigger parameter a roll hit plays (twice per row at the song speed); its effect type is Exx. */
export function chopRetrigParam(speed: number): number {
  return 0x90 | Math.max(1, Math.min(15, Math.floor(speed / 2)));
}

/** How a chop writes and reads its retrigger and note delay in one song format. Both count ticks. */
export interface ChopEffects {
  retrig(speed: number): [effTyp: number, eff: number];
  /** `ticks` > 0. */
  delay(ticks: number): [effTyp: number, eff: number];
  isRetrig(effTyp: number | undefined, eff: number | undefined): boolean;
  /** The delay in ticks a cell column holds, 0 when it holds none. */
  delayTicks(effTyp: number | undefined, eff: number | undefined): number;
  /** Effect types a toggled retrigger may overwrite in column 1 (the family it shares a column with). */
  sharesColumn(effTyp: number): boolean;
  /** The cell fields that cut the note `ticks` (0 .. speed - 1) into a row. */
  cut(ticks: number): Partial<ChopCell>;
}

const TRACKER_CHOP_EFFECTS: ChopEffects = {
  retrig: (speed) => [EFFECT_EXTENDED, chopRetrigParam(speed)],
  delay: (ticks) => [EFFECT_EXTENDED, 0xD0 | Math.min(15, ticks)],
  isRetrig: (effTyp, eff) => effTyp === EFFECT_EXTENDED && ((eff ?? 0) & 0xF0) === 0x90,
  delayTicks: (effTyp, eff) => (effTyp === EFFECT_EXTENDED && ((eff ?? 0) & 0xF0) === 0xD0 ? (eff ?? 0) & 0x0F : 0),
  sharesColumn: (effTyp) => effTyp === EFFECT_EXTENDED,
  cut: (ticks) => ({ effTyp: EFFECT_EXTENDED, eff: 0xC0 | ticks }),
};

// Furnace cells hold raw Furnace codes: 0Cxx retrigger every xx ticks, EDxx delay the row xx ticks
// (furnace-wasm/common/FurnaceSequencer.cpp, case 0x0c and case 0xed); Exy there is no retrigger or delay.
const FURNACE_RETRIG = 0x0C;
const FURNACE_DELAY = 0xED;
const FURNACE_CUT = 0xEC;
const FURNACE_CHOP_EFFECTS: ChopEffects = {
  retrig: (speed) => [FURNACE_RETRIG, chopRetrigParam(speed) & 0x0F],
  delay: (ticks) => [FURNACE_DELAY, Math.min(15, ticks)],
  isRetrig: (effTyp, eff) => effTyp === FURNACE_RETRIG && (eff ?? 0) > 0,
  delayTicks: (effTyp, eff) => (effTyp === FURNACE_DELAY ? eff ?? 0 : 0),
  sharesColumn: (effTyp) => effTyp === FURNACE_RETRIG || effTyp === FURNACE_DELAY,
  // ECxx cuts only for 0 < xx < speed (case 0xec); a cut on the row's first tick is a note off (XM 97).
  cut: (ticks) => (ticks > 0 ? { effTyp: FURNACE_CUT, eff: ticks } : { note: 97 }),
};

/** The song formats whose effect codes the chop writes: tracker cells hold XM numbering for MOD, XM, IT and S3M. */
export type ChopTrackerFormat = 'mod' | 'xm' | 'it';
export type ChopEffectFormat = ChopTrackerFormat | 'furnace';
/** An effect's code per format, null where the format has no such command (the hit plays without it). */
type ChopEffectCodes = Readonly<Record<ChopEffectFormat, number | null>>;
// Tracker codes are the XM numbers every tracker importer maps to (ITParser.ts / S3MParser.ts convert
// IT/S3M D, E, F, X, SCx to 0A, 02, 01, 08, ECx; docs/formats/amiga-standard-effects.md lists 8xx and Axy).
// Furnace codes: third-party/furnace-master/doc/3-pattern/effects.md (0Axy, 01xx, 02xx, 80xx, ECxx), played by
// furnace-wasm/common/FurnaceSequencer.cpp case 0x0a, 0x01, 0x02, 0x80, 0xec.
/** Note cut: tracker ECx (param 0xC0 | ticks), Furnace ECxx (param = ticks). */
export const NOTE_CUT_CODE: ChopEffectCodes = { mod: EFFECT_EXTENDED, xm: EFFECT_EXTENDED, it: EFFECT_EXTENDED, furnace: FURNACE_CUT };
/** Volume slide xy: x up, y down per tick. */
export const VOLUME_SLIDE_CODE: ChopEffectCodes = { mod: 0x0A, xm: 0x0A, it: 0x0A, furnace: 0x0A };
export const PORTA_UP_CODE: ChopEffectCodes = { mod: 0x01, xm: 0x01, it: 0x01, furnace: 0x01 };
export const PORTA_DOWN_CODE: ChopEffectCodes = { mod: EFFECT_PORTA_DOWN, xm: EFFECT_PORTA_DOWN, it: EFFECT_PORTA_DOWN, furnace: 0x02 };
/** Set panning 00 left, 80 centre, FF right: XM 8xx, IT Xxx (as 08), Furnace 80xx (linear). Amiga MOD has no panning. */
export const PANNING_CODE: ChopEffectCodes = { mod: null, xm: 0x08, it: 0x08, furnace: 0x80 };
/**
 * Effect columns a chop hit may fill: MOD, XM, IT and S3M have one (the volume column holds velocity);
 * a Furnace cell up to the three the chop writes (91xx / retrigger / 92xx).
 */
/**
 * What a Furnace chip channel needs to turn the chop's fade and sweep into its own units.
 * volMax: the channel's GET_VOLMAX (channelVolume.ts maxVolumeOfChannel).
 * slidesOnFirstTick: the song lacks compat flag noSlidesOnFirstTick (FurnaceSequencer.cpp:1716, 1904).
 * pitchSlideSpeed / linearPitch: song compat flags (defaults 4 / on, FurnaceSequencerSerializer.ts packCompatFlags).
 */
export interface FurnaceChopScale { volMax: number; slidesOnFirstTick: boolean; pitchSlideSpeed: number; linearPitch: boolean }

export const CHOP_EFFECT_COLUMNS: Readonly<Record<ChopEffectFormat, number>> = { mod: 1, xm: 1, it: 1, furnace: 3 };

const COLUMN_FIELDS = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4']] as const;

/**
 * Pitch slide param for an XM-unit sweep (xx / 16 semitone per tick, on speed - 1 ticks a row). Furnace in
 * linear pitch slides xx * pitchSlideSpeed / 128 semitone per tick on every chip (FurnaceSequencer.cpp:1904-1908
 * sends NOTE_PORTA xx * pitchSlideSpeed; engine.cpp:1846-1849 calcBaseFreq = note << 7 in linear pitch),
 * so the same rise over a row is xx * 8 * (speed - 1) / (pitchSlideSpeed * slide ticks).
 */
function sweepParam(xm: number, speed: number, scale: FurnaceChopScale | undefined): number {
  // shortcut: non-linear Furnace pitch slides in chip period units that depend on chip and note, so the XM amount stays; upgrade with a per-chip period model.
  if (!scale || !scale.linearPitch) return Math.min(0xFF, xm);
  const ticks = scale.slidesOnFirstTick ? speed : speed - 1;
  return Math.max(1, Math.min(0xFF, Math.round(xm * 8 * Math.max(1, speed - 1) / (scale.pitchSlideSpeed * Math.max(1, ticks)))));
}

/** Writes code + param into the first empty column of the first `columns`; false when all are taken. */
function setFreeColumn(cell: ChopCell, columns: number, code: number, param: number): boolean {
  for (const [typ, val] of COLUMN_FIELDS.slice(0, columns)) {
    if ((cell[typ] ?? 0) === 0 && (cell[val] ?? 0) === 0) { cell[typ] = code; cell[val] = param; return true; }
  }
  return false;
}

/**
 * The hits' gate, sweep, fade and pan in the format's free effect columns (CHOP_EFFECT_COLUMNS). Fixed
 * priority: what the hit already plays (sample offset, retrigger, delay, slide, stretch) keeps its
 * columns; then sweep, fade, gate, pan; what does not fit is dropped. Gate can fall on almost every hit,
 * so it comes after the sweep (roll hits only) and fade (long or reversed hits), which it would starve. Sweep and fade also run on the
 * empty rows after the hit, until the next hit, the end of the bar or a row with no free column.
 */
function writeEffectCommands(cells: ChopCell[], events: readonly ChopEvent[], options: ChopCellOptions): void {
  const format: ChopEffectFormat = options.furnaceEffects ? 'furnace' : options.effectFormat ?? 'xm';
  const { speed } = options;
  const scale = format === 'furnace' ? options.furnaceScale : undefined;
  // A chip-scaled Furnace record also fills column 4 (pan); records from before keep three, so their cells match.
  const columns = scale ? 4 : CHOP_EFFECT_COLUMNS[format];
  const slideTicks = scale?.slidesOnFirstTick ? speed : speed - 1;
  const hitRows = new Set(events.map((e) => e.bar * 16 + e.step));
  // Furnace 0Axy runs on across rows and notes until 0A00 (FurnaceSequencer.cpp:844-857, 1717); a note
  // or the volume column never stops it. Tracker Axy lasts its row only, and A00 there repeats the last rate.
  let sliding = false;
  for (const event of events) {
    const row = event.bar * 16 + event.step;
    const cell = cells[row];
    if (!cell || cell.note === 0) continue;
    let tail = 0;
    while (row + tail + 1 < Math.min(cells.length, (event.bar + 1) * 16) && !hitRows.has(row + tail + 1)) tail++;
    const wanted: { code: number | null; param: number; runs: boolean }[] = [];
    // The hit after a Furnace fade stops the slide (its volume column restores the level), unless it fades itself.
    if (sliding && !(event.fade && slideTicks > 0)) wanted.push({ code: VOLUME_SLIDE_CODE[format], param: 0, runs: false });
    sliding = false;
    if (event.sweep) {
      wanted.push({ code: (event.sweep > 0 ? PORTA_UP_CODE : PORTA_DOWN_CODE)[format], param: sweepParam(Math.abs(event.sweep), speed, scale), runs: true });
    }
    if (event.fade && slideTicks > 0) {
      // Reach silence (out) or full volume (in) by the next hit. Tracker: one volume step (of 64) per tick
      // and x, on every tick but the first of a row. Furnace 0Axy moves x * 64 of ch.volume (volume << 8)
      // per tick, so x / 4 of the chip's own volume steps (FurnaceSequencer.cpp:844-850, applied at 1716).
      const volume = scale ? xmVolToFurnace(cell.volume, scale.volMax) : cell.volume - 0x10;
      const need = event.fade === 'out' ? volume : (scale ? scale.volMax : 64) - volume;
      const rate = Math.max(1, Math.min(15, Math.ceil((scale ? need * 4 : need) / ((tail + 1) * slideTicks))));
      wanted.push({ code: VOLUME_SLIDE_CODE[format], param: event.fade === 'out' ? rate : rate << 4, runs: true });
    }
    if (event.gate !== undefined) {
      const delayTicks = Math.min(speed - 1, Math.round(event.delay * speed));
      const ticks = Math.min(speed - 1, 15, delayTicks + Math.max(1, Math.round(event.gate * speed)));
      const code = NOTE_CUT_CODE[format];
      if (ticks > delayTicks) wanted.push({ code, param: code === EFFECT_EXTENDED ? 0xC0 | ticks : ticks, runs: false });
    }
    if (event.pan !== undefined) wanted.push({ code: PANNING_CODE[format], param: event.pan, runs: false });
    for (const { code, param, runs } of wanted) {
      if (code === null) continue;
      if (!setFreeColumn(cell, columns, code, param)) break;
      if (format === 'furnace' && code === VOLUME_SLIDE_CODE.furnace && param !== 0) sliding = true;
      for (let r = row + 1; runs && r <= row + tail && setFreeColumn(cells[r], columns, code, param); r++);
    }
  }
}

/**
 * The inverse of writeEffectCommands on one hit cell: the gate, fade, sweep and pan its effect columns
 * play, read with the same code tables and scale, so writing the result back gives the same codes.
 * `delay` is the hit's event.delay (the gate's cut tick counts from it). A volume slide of 00 (the
 * Furnace stop after a fade) is no fade; MOD has no pan code, so it never reads one.
 */
export function readEffectCommands(cell: ChopCell, delay: number, options: ChopCellOptions): Pick<ChopEvent, 'gate' | 'fade' | 'sweep' | 'pan'> {
  const format: ChopEffectFormat = options.furnaceEffects ? 'furnace' : options.effectFormat ?? 'xm';
  const { speed } = options;
  const scale = format === 'furnace' ? options.furnaceScale : undefined;
  const out: Pick<ChopEvent, 'gate' | 'fade' | 'sweep' | 'pan'> = {};
  for (const [typ, val] of COLUMN_FIELDS) {
    const code = cell[typ] ?? 0;
    const param = cell[val] ?? 0;
    if (code === 0 && param === 0) continue;
    if (code === PORTA_UP_CODE[format] || code === PORTA_DOWN_CODE[format]) {
      out.sweep ??= sweepAmount(param, speed, scale) * (code === PORTA_UP_CODE[format] ? 1 : -1);
    } else if (code === VOLUME_SLIDE_CODE[format] && param !== 0) {
      out.fade ??= (param & 0x0F) !== 0 ? 'out' : 'in';
    } else if (code === NOTE_CUT_CODE[format] && (code !== EFFECT_EXTENDED || (param & 0xF0) === 0xC0)) {
      const ticks = code === EFFECT_EXTENDED ? param & 0x0F : param;
      const delayTicks = Math.min(speed - 1, Math.round(delay * speed));
      if (ticks > delayTicks) out.gate ??= (ticks - delayTicks) / speed;
    } else if (code === PANNING_CODE[format]) {
      out.pan ??= param;
    }
  }
  return out;
}

/** The XM-unit sweep that sweepParam turns into `param`. */
function sweepAmount(param: number, speed: number, scale: FurnaceChopScale | undefined): number {
  if (!scale || !scale.linearPitch) return param;
  const ticks = scale.slidesOnFirstTick ? speed : speed - 1;
  return param * scale.pitchSlideSpeed * Math.max(1, ticks) / (8 * Math.max(1, speed - 1));
}

/** The retrigger / delay effects of the song format: Furnace codes in a Furnace song, else tracker E9x / EDx. */
export function chopEffects(furnace: boolean | undefined): ChopEffects {
  return furnace ? FURNACE_CHOP_EFFECTS : TRACKER_CHOP_EFFECTS;
}

/**
 * One cell per row for `bars * 16` rows (16 rows per bar); rows without an event are
 * empty cells, so writing the result replaces the whole range. The note is the typed
 * note: the instrument's base note, plus the roll's rise.
 */
export function chopEventsToCells(events: readonly ChopEvent[], options: ChopCellOptions): ChopCell[] {
  const cells: ChopCell[] = Array.from({ length: options.bars * 16 }, () => (
    { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 }
  ));
  const hitRows = new Set(events.map((e) => e.bar * 16 + e.step));
  for (const event of events) {
    const cell = cells[event.bar * 16 + event.step];
    if (!cell) continue;
    const forward = options.instrumentIds[event.slice];
    if (forward === undefined) continue;
    cell.note = Math.max(1, Math.min(96, options.baseNote + event.pitch));
    cell.volume = 0x10 + Math.round(Math.max(0, Math.min(1, event.velocity)) * 64);
    const row = event.bar * 16 + event.step;
    if (event.slide !== undefined) {
      // 2xx needs the one effect column, so the hit plays its slice instrument, never 9xx.
      cell.instrument = forward;
      for (let r = row; r < (event.bar + 1) * 16 && (r === row || !hitRows.has(r)); r++) {
        cells[r].effTyp = EFFECT_PORTA_DOWN;
        cells[r].eff = event.slide;
      }
      continue;
    }
    if (event.stretch !== undefined) {
      const src = options.stretchSource;
      const at = src ? Math.round((src.starts[event.slice]! + event.stretch * src.lengths[event.slice]!) / SAMPLE_OFFSET_UNIT) : NaN;
      if (src && at <= 0xFF) {
        cell.instrument = src.instrument;
        cell.effTyp = TRACKER_SAMPLE_OFFSET;
        cell.eff = at;
        // A stretch grain lasts one row: cut it there unless a hit follows.
        const next = cells[row + 1];
        if (next && next.note === 0 && next.effTyp === 0 && !hitRows.has(row + 1)) {
          next.effTyp = EFFECT_EXTENDED;
          next.eff = 0xC0;
        }
        continue;
      }
    }
    const reversed = event.reverse ? options.reverseInstrumentIds.get(event.slice) : undefined;
    const offset = reversed === undefined ? options.sampleOffset?.offsets.get(event.slice) : undefined;
    cell.instrument = reversed ?? (offset !== undefined
      ? chopSegmentInstrument(options.sampleOffset!.segments, event.slice, options.sampleOffset!.instrument)
      : forward);
    const delayTicks = Math.min(options.speed - 1, Math.round(event.delay * options.speed));
    const fx = chopEffects(options.furnaceEffects);
    const extended = event.retrig ? fx.retrig(options.speed) : delayTicks > 0 ? fx.delay(delayTicks) : null;
    if (offset !== undefined) {
      // 9xx takes the first column; retrig / delay move to the second, which an XM cell cannot hold.
      const effTyp = options.sampleOffset!.effTyp ?? TRACKER_SAMPLE_OFFSET;
      setOffsetEffect(cell, effTyp, offset, furnaceOffsetHigh(effTyp));
      if (extended) [cell.effTyp2, cell.eff2] = extended;
    } else if (extended) {
      [cell.effTyp, cell.eff] = extended;
    }
  }
  if (options.sampleOffset) addSliceCuts(cells, events, options, options.sampleOffset);
  writeEffectCommands(cells, events, options);
  return cells;
}

/**
 * A 9xx hit plays the break on past its slice: cut it (ECx) at the row and tick its slice ends,
 * when that lands on an empty row before the next hit (a later hit cuts it anyway).
 */
function addSliceCuts(cells: ChopCell[], events: readonly ChopEvent[], options: ChopCellOptions, { sliceRows, effTyp = TRACKER_SAMPLE_OFFSET }: NonNullable<ChopCellOptions['sampleOffset']>): void {
  for (const event of events) {
    const row = event.bar * 16 + event.step;
    if (cells[row]?.effTyp !== effTyp) continue;
    const delayTicks = Math.min(options.speed - 1, Math.round(event.delay * options.speed));
    const endTicks = delayTicks + (sliceRows[event.slice] ?? 0) * options.speed;
    const cutRow = row + Math.floor(endTicks / options.speed);
    if (cutRow === row || cutRow >= cells.length) continue;
    let free = true;
    for (let r = row + 1; r <= cutRow; r++) if (cells[r].note !== 0) free = false;
    if (!free || cells[cutRow].effTyp !== 0) continue;
    Object.assign(cells[cutRow], chopEffects(options.furnaceEffects).cut(Math.min(15, options.speed - 1, Math.floor(endTicks % options.speed))));
  }
}

/** Kick, snare (ghosts and rolls with it) and hats as lanes 0, 1, 2. */
const LANE_OF: Record<HitClass, number> = { kick: 0, snare: 1, ghost: 1, hat: 2 };

/**
 * The channel lane of each event when the pattern is split by drum class. With fewer than three
 * free channels the hats fold onto lane 0 first, then the snares. `folded` names what moved.
 */
export function chopEventLanes(
  events: readonly ChopEvent[], slices: readonly ChopSlice[], freeChannels: number,
): { lanes: number[]; laneCount: number; folded: string[] } {
  const laneCount = Math.max(1, Math.min(3, freeChannels));
  const lanes = events.map((e) => {
    const lane = LANE_OF[slices[e.slice]?.hitClass ?? 'kick'];
    return lane < laneCount ? lane : 0;
  });
  const folded = laneCount === 3 ? [] : laneCount === 2 ? ['hats'] : ['hats', 'snares'];
  return { lanes, laneCount, folded };
}

/** Rows of 16ths per generated pattern (four bars). */
export const CHOP_ROWS_PER_PATTERN = 64;

/** Cell fingerprint of a pattern: every channel's rows, the fields a hand edit changes. */
export function chopPatternFingerprint(pattern: Pick<Pattern, 'channels'>): string {
  return pattern.channels.map((ch) => ch.rows.map((r) =>
    // Column 3 joins only when set, so a fingerprint stored before 92xx existed still matches.
    `${r.note},${r.instrument},${r.volume},${r.effTyp},${r.eff},${r.effTyp2},${r.eff2}${r.effTyp3 || r.eff3 ? `,${r.effTyp3},${r.eff3}` : ''}`).join(';')).join('|');
}

/**
 * The patterns of the last Generate from `sourceInstrumentId`, in generation order, and whether a
 * later Generate may replace them: not when one was edited by hand or deleted, nor when the owner typed
 * them (an adopted region). Null = none in the song.
 */
export function findChopRegeneration(
  patterns: readonly Pick<Pattern, 'channels' | 'chopRegion'>[], sourceInstrumentId: number,
): { generation: number; indices: number[]; replaceable: boolean } | null {
  let generation = -1;
  for (const p of patterns) {
    if (p.chopRegion?.sourceInstrumentId === sourceInstrumentId) generation = Math.max(generation, p.chopRegion.generation);
  }
  if (generation < 0) return null;
  const indices = patterns.map((p, i) => (p.chopRegion?.generation === generation ? i : -1)).filter((i) => i >= 0)
    .sort((a, b) => patterns[a].chopRegion!.index - patterns[b].chopRegion!.index);
  const expected = Math.ceil(patterns[indices[0]].chopRegion!.options.bars * 16 / CHOP_ROWS_PER_PATTERN);
  const replaceable = !patterns[indices[0]].chopRegion!.adopted && indices.length === expected
    && indices.every((i) => chopPatternFingerprint(patterns[i]) === patterns[i].chopRegion!.fingerprint);
  return { generation, indices, replaceable };
}

/** No cell in any channel holds a note, instrument, volume or effect. */
export function patternIsEmpty(pattern: Pick<Pattern, 'channels'>): boolean {
  return pattern.channels.every((ch) => ch.rows.every((c) =>
    !c.note && !c.instrument && !c.volume && !c.effTyp && !c.eff && !c.effTyp2 && !c.eff2 && !c.effTyp3 && !c.eff3));
}

/**
 * The pattern indices a Generate of `count` patterns writes, in chop order. `replace` (the last generation,
 * when it may be replaced) wins; else new patterns go after the last. A song that is only the untouched default
 * pattern (one empty pattern, order [0]) has nothing to keep, so the chop starts in that pattern: appending
 * left an empty position 0 in front of the break, and removing it by hand was the owner's only way out.
 * Indices past the end are new patterns the caller appends to the song and the order.
 */
export function chopTargetIndices(
  patterns: readonly Pick<Pattern, 'channels' | 'chopRegion'>[], patternOrder: readonly number[], count: number,
  replace: readonly number[] | null = null,
): number[] {
  if (replace) return [...replace];
  const onlyDefault = patterns.length === 1 && !patterns[0].chopRegion && patternIsEmpty(patterns[0])
    && patternOrder.length <= 1 && (patternOrder[0] ?? 0) === 0;
  const first = onlyDefault ? 0 : patterns.length;
  return Array.from({ length: count }, (_, n) => first + n);
}
