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
import { GROOVE_TEMPLATES, stepAccent, type Lfsr } from '../../engine/uprough/hitPlacement';
import {
  BACKBONE_STEPS, CHOP_STYLE_STEPS, REVERSE_SNARE_STEPS, chopBarStream, densityBias, pickNoRepeat,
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
}

type Hit = Omit<ChopEvent, 'bar' | 'step'>;
type Bar = (Hit | null)[];

function hit(slice: number, step: number, level = 0.94): Hit {
  return { slice, reverse: false, pitch: 0, velocity: Math.min(1, level * stepAccent(step)), retrig: false, delay: 0 };
}

export function generateChopPattern(
  slices: readonly AnnotatedBeatSlice[], sourceBars: number, options: ChopOptions,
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

  const swing = style === 'boom_bap' ? (GROOVE_TEMPLATES.MPC60_Loose?.swing ?? 0) : 0;
  const events: ChopEvent[] = [];

  for (let bar = 0; bar < options.bars; bar++) {
    const rnd = chopBarStream(seed, bar);
    const phrase = bar % 8;
    const halfTime = style === 'half_time' || (style === 'jungle' && variation > 0.3 && (phrase === 4 || phrase === 5));
    const own = sourceBar(bar % sourceBars);
    let grid: Bar;
    if (halfTime) grid = classGrid('half_time', rnd);
    // A break whose slices do not sit on its bars (grid slices, one-shots) falls back to the class grid.
    else if (style === 'jungle' && own.filter(Boolean).length >= 4) grid = own;
    else grid = classGrid(style, rnd);

    if (variation > 0 && bar % 2 === 1 && !halfTime) {
      // Offset re-order: one beat of the bar is replaced by another beat of the break.
      if (rnd.next() < variation) {
        const target = 1 + Math.min(2, Math.floor(rnd.next() * 3));
        const from = sourceBar(Math.min(sourceBars - 1, Math.floor(rnd.next() * sourceBars)));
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
    if (rnd.next() < variation * 0.4) {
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
    if (variation > 0 && bar % 4 === 1 && rnd.next() < 0.4 + variation) {
      const step = REVERSE_SNARE_STEPS[Math.min(3, Math.floor(rnd.next() * 4))];
      grid[step] = { ...hit(snares[0], step, 0.8), reverse: true };
    }

    // Backbone: kick on one, snare on two and four (half-time: snare on three).
    if (!isClass(grid[0], 'kick')) grid[0] = hit(kicks[0], 0);
    for (const step of halfTime ? [8] : [4, 12]) {
      if (!isClass(grid[step], 'snare')) grid[step] = hit(snares[0], step);
    }

    // Fills: a 1/16 roll into bar 4, an accelerating roll (1/8, 1/16, 1/32) into bar 8; pitch rises per hit.
    const roll = phrase === 3 ? [12, 13, 14, 15] : phrase === 7 ? [8, 10, 12, 13, 14, 15] : [];
    if (phrase === 7) grid[9] = grid[11] = null;
    roll.forEach((step, i) => {
      grid[step] = {
        slice: snares[0], reverse: false, pitch: i, retrig: step >= 14, delay: 0,
        velocity: Math.min(1, 1 - 0.08 * (roll.length - 1 - i)),
      };
    });

    grid.forEach((cell, step) => {
      if (cell) events.push({ bar, step, ...cell, delay: step % 2 === 1 && !cell.retrig ? swing : 0 });
    });
  }
  return events;
}

/** The cell fields the generator writes; the shape `setCell` takes. */
export interface ChopCell { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2?: number; eff2?: number }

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
  /**
   * Sample offset mode: a slice with an entry in `offsets` plays `instrument` (the whole break) with
   * 9xx = its offset, and is cut (ECx) where its slice ends when no hit follows before then.
   * `sliceRows` is each slice's length in rows. Reverse hits and slices without an offset keep their
   * slice instruments.
   */
  sampleOffset?: { instrument: number; offsets: ReadonlyMap<number, number>; sliceRows: readonly number[] };
}

const EFFECT_EXTENDED = 0x0E;
const EFFECT_SAMPLE_OFFSET = 0x09;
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
 * One cell per row for `bars * 16` rows (16 rows per bar); rows without an event are
 * empty cells, so writing the result replaces the whole range. The note is the typed
 * note: the instrument's base note, plus the roll's rise.
 */
export function chopEventsToCells(events: readonly ChopEvent[], options: ChopCellOptions): ChopCell[] {
  const cells: ChopCell[] = Array.from({ length: options.bars * 16 }, () => (
    { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 }
  ));
  for (const event of events) {
    const cell = cells[event.bar * 16 + event.step];
    if (!cell) continue;
    const forward = options.instrumentIds[event.slice];
    if (forward === undefined) continue;
    cell.note = Math.max(1, Math.min(96, options.baseNote + event.pitch));
    const reversed = event.reverse ? options.reverseInstrumentIds.get(event.slice) : undefined;
    const offset = reversed === undefined ? options.sampleOffset?.offsets.get(event.slice) : undefined;
    cell.instrument = reversed ?? (offset !== undefined ? options.sampleOffset!.instrument : forward);
    cell.volume = 0x10 + Math.round(Math.max(0, Math.min(1, event.velocity)) * 64);
    const delayTicks = Math.min(options.speed - 1, Math.round(event.delay * options.speed));
    let extended = 0;
    if (event.retrig) extended = 0x90 | Math.max(1, Math.min(15, Math.floor(options.speed / 2)));
    else if (delayTicks > 0) extended = 0xD0 | Math.min(15, delayTicks);
    if (offset !== undefined) {
      // 9xx takes the first column; retrig / delay move to the second, which an XM cell cannot hold.
      cell.effTyp = EFFECT_SAMPLE_OFFSET;
      cell.eff = offset;
      if (extended) { cell.effTyp2 = EFFECT_EXTENDED; cell.eff2 = extended; }
    } else if (extended) {
      cell.effTyp = EFFECT_EXTENDED;
      cell.eff = extended;
    }
  }
  if (options.sampleOffset) addSliceCuts(cells, events, options, options.sampleOffset.sliceRows);
  return cells;
}

/**
 * A 9xx hit plays the break on past its slice: cut it (ECx) at the row and tick its slice ends,
 * when that lands on an empty row before the next hit (a later hit cuts it anyway).
 */
function addSliceCuts(cells: ChopCell[], events: readonly ChopEvent[], options: ChopCellOptions, sliceRows: readonly number[]): void {
  for (const event of events) {
    const row = event.bar * 16 + event.step;
    if (cells[row]?.effTyp !== EFFECT_SAMPLE_OFFSET) continue;
    const delayTicks = Math.min(options.speed - 1, Math.round(event.delay * options.speed));
    const endTicks = delayTicks + (sliceRows[event.slice] ?? 0) * options.speed;
    const cutRow = row + Math.floor(endTicks / options.speed);
    if (cutRow === row || cutRow >= cells.length) continue;
    let free = true;
    for (let r = row + 1; r <= cutRow; r++) if (cells[r].note !== 0) free = false;
    if (!free || cells[cutRow].effTyp !== 0) continue;
    cells[cutRow].effTyp = EFFECT_EXTENDED;
    cells[cutRow].eff = 0xC0 | Math.min(15, options.speed - 1, Math.floor(endTicks % options.speed));
  }
}
