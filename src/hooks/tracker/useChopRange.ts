/**
 * Live chop (plan thoughts/shared/plans/2026-12-03_live-chop-editing.md, phase L3): the generator
 * controls of the pattern editor's Chop strip. The range is the selection widened to whole beats,
 * or the whole region without one; every lane of the region changes. A knob move writes the cells at
 * once (one write per animation frame), and one gesture is one undo step: the coalesce key lives
 * until 600 ms without a change or a selection change. Hand-edited rows stay (regenerateChopBars).
 */

import { useEffect, useRef } from 'react';
import { useTrackerStore, useCursorStore, useInstrumentStore, notify } from '@stores';
import type { InstrumentChange } from '@stores/useHistoryStore';
import type { BlockSelection, ChopRegion, Pattern } from '@typedefs/tracker';
import type { ChopOptions } from '@/lib/audio/BreakPatternGenerator';
import {
  chopLaneSteps, keptChopRows, regenerateChopBars, rotateChopRange, shuffleChopRange, toggleLockedHit,
  type ChopLaneStep, type ChopOverride,
} from '@/lib/audio/chopRegion';
import {
  adoptChopSource, chopGenerationIndices, chopRangeRows, chopRangeLabel, chopRangeSettings, missingChopInstruments, withChopInstruments,
  type AdoptInstrument,
} from '@/lib/audio/chopRegionLive';
import { adoptChopPattern, sliceInstrumentIds } from '@/lib/audio/breakPatternToTracker';

/**
 * What Adopt as Chop would adopt in `pattern`: the selection's channels and rows, else the cursor
 * channel's whole pattern. `reason` = why the menu entry is disabled.
 */
export function adoptChopCheck(
  pattern: Pattern | undefined, selection: BlockSelection | null, channel: number, instruments: readonly AdoptInstrument[],
): ReturnType<typeof adoptChopSource> {
  if (!pattern) return { reason: 'No pattern' };
  if (pattern.chopRegion) return { reason: 'Already a chop pattern' };
  if (!selection) return adoptChopSource(pattern, [channel], 0, pattern.length, instruments);
  const first = Math.min(selection.startChannel, selection.endChannel);
  const channels = Array.from({ length: Math.abs(selection.endChannel - selection.startChannel) + 1 }, (_, i) => first + i);
  return adoptChopSource(pattern, channels, Math.min(selection.startRow, selection.endRow),
    Math.max(selection.startRow, selection.endRow) + 1, instruments);
}

/** Adopt as Chop on the current pattern (adoptChopCheck picks the break and lanes), one undo step. */
export async function adoptChop(): Promise<void> {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  const { selection, cursor } = useCursorStore.getState();
  const { instruments } = useInstrumentStore.getState();
  const check = adoptChopCheck(patterns[currentPatternIndex], selection, cursor.channelIndex, instruments);
  if ('reason' in check) { notify.warning(check.reason); return; }
  const source = instruments.find((inst) => inst.id === check.sourceId)!;
  try {
    const hits = await adoptChopPattern(source, currentPatternIndex, check.channels);
    notify.success(`Adopted ${hits} hits as a chop: the Chop strip and slice lane now work on this pattern`);
  } catch (error) {
    notify.error(error instanceof Error ? error.message : String(error));
  }
}

/** A gesture ends after this long without a change. */
export const CHOP_GESTURE_IDLE_MS = 600;

export interface ChopTarget {
  /** Song pattern indices of the generation, in generation order. */
  indices: number[];
  region: ChopRegion;
  /** Generation rows, end exclusive, whole beats. */
  fromRow: number;
  toRow: number;
}

/** The generation and range under the cursor, or null when the current pattern was not generated. */
export function chopTarget(
  patterns: readonly Pattern[], patternIndex: number, selection: Pick<BlockSelection, 'startRow' | 'endRow'> | null,
): ChopTarget | null {
  const indices = chopGenerationIndices(patterns, patternIndex);
  const region = patterns[patternIndex]?.chopRegion;
  if (!region || indices.length === 0) return null;
  return { indices, region, ...chopRangeRows(region, selection) };
}

/** Hand-edited generation rows inside the range (they are kept by every change). */
export function chopKeptRows(patterns: readonly Pattern[], target: ChopTarget): number[] {
  return keptChopRows(target.indices.map((i) => patterns[i]))
    .filter((row) => row >= target.fromRow && row < target.toRow);
}

/** The settings Original writes and Hold to Compare plays: the break's own bars in order, no fills. */
export const CHOP_ORIGINAL: ChopOverride = { drift: 0, variation: 0, fillFrequency: 0 };

/** Lock or unlock generation row `row` on every pattern of the generation, one undo step. */
export function chopToggleLock(target: ChopTarget, row: number): void {
  useTrackerStore.getState().multiPatternEdit('Lock Hit', (song) => {
    for (const i of target.indices) {
      const region = song.patterns[i]?.chopRegion;
      if (region) region.lockedHits = toggleLockedHit(region.lockedHits, row);
    }
  });
}

/** Rotate the free rows of the range one step later (1) or earlier (-1), one undo step. */
export function chopRotate(target: ChopTarget, delta: 1 | -1): void {
  useTrackerStore.getState().multiPatternEdit(delta > 0 ? 'Rotate Right' : 'Rotate Left', (song) =>
    rotateChopRange(target.indices.map((i) => song.patterns[i]), target.fromRow, target.toRow, delta));
}

/** Shuffle the free hits of the range with `seed`, one undo step. */
export function chopShuffle(target: ChopTarget, seed: number): void {
  useTrackerStore.getState().multiPatternEdit('Shuffle', (song) =>
    shuffleChopRange(target.indices.map((i) => song.patterns[i]), target.fromRow, target.toRow, seed));
}

/**
 * Hold to Compare: put the range's Original chop into the patterns without an undo step and
 * return the function that puts the exact patterns back. Instruments are not made: a slice
 * that has none keeps the generator's fallback.
 */
export function chopCompare(target: ChopTarget): () => void {
  const store = useTrackerStore.getState();
  const saved = target.indices.map((i) => store.patterns[i]);
  const { patterns } = regenerateChopBars(saved, target.fromRow, target.toRow, CHOP_ORIGINAL);
  target.indices.forEach((i, n) => store.replacePattern(i, patterns[n]));
  return () => target.indices.forEach((i, n) => useTrackerStore.getState().replacePattern(i, saved[n]));
}

let gestureCount = 0;

/**
 * One coalesce key per gesture: the same key while changes keep coming for the same range and
 * control, a new one after `idleMs` without a change, on another range or control, or after retire().
 */
export function createGestureKey(idleMs = CHOP_GESTURE_IDLE_MS): { take: (base: string) => string; retire: () => void } {
  let key: string | null = null;
  let base = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const retire = () => { clearTimeout(timer); key = null; };
  return {
    take(next) {
      if (key === null || base !== next) { base = next; key = `${next}#${++gestureCount}`; }
      clearTimeout(timer);
      timer = setTimeout(retire, idleMs);
      return key;
    },
    retire,
  };
}

/**
 * Find or make the slice instruments (slice -> id) a change needs, through the store path Generate
 * uses, and the history entries that put the new ones into the caller's undo step.
 */
export async function makeChopInstruments(
  region: ChopRegion, missing: { reverse: readonly number[]; forward: readonly number[] },
): Promise<{ reverse: Map<number, number>; forward: Map<number, number>; instruments: InstrumentChange[] }> {
  const created: number[] = [];
  let reverse = new Map<number, number>();
  let forward = new Map<number, number>();
  const source = useInstrumentStore.getState().instruments.find((inst) => inst.id === region.sourceInstrumentId);
  const slices = source?.sample?.slices ?? [];
  // Slices re-detected since Generate no longer match the snapshot: those hits keep their fallback.
  const known = (list: readonly number[]) => list.filter((i) => i < slices.length);
  if (source && (missing.reverse.length > 0 || missing.forward.length > 0)) {
    forward = await sliceInstrumentIds(source, slices, known(missing.forward), false, created);
    reverse = await sliceInstrumentIds(source, slices, known(missing.reverse), true, created);
  }
  const instruments: InstrumentChange[] = created.flatMap((id) => {
    const config = useInstrumentStore.getState().instruments.find((inst) => inst.id === id);
    return config ? [{ id, before: null, after: structuredClone(config) }] : [];
  });
  return { reverse, forward, instruments };
}

/**
 * Apply `change` to the range under the cursor: make the slice instruments its hits need (the same
 * store path Generate uses; they join the undo step), then rewrite the range on every lane.
 * `keyFor` turns the range + control base into the coalesce key. Returns the kept rows, or null
 * when the cursor is not in a generated pattern.
 */
export async function writeChopChange(
  change: ChopOverride, control: string, keyFor?: (base: string) => string,
): Promise<number[] | null> {
  const target = chopTarget(useTrackerStore.getState().patterns, useTrackerStore.getState().currentPatternIndex,
    useCursorStore.getState().selection);
  if (!target) return null;
  const { indices, region, fromRow, toRow } = target;

  const { reverse, forward, instruments } = await makeChopInstruments(region, missingChopInstruments(region, fromRow, toRow, change));

  // Instruments are made asynchronously: write against the patterns as they are now.
  const tracker = useTrackerStore.getState();
  const current = indices.map((i) => tracker.patterns[i]);
  if (current.some((p) => p?.chopRegion?.generation !== region.generation)) return null;
  const { patterns: out, kept } = regenerateChopBars(withChopInstruments(current, reverse, forward), fromRow, toRow, change);
  const base = `chop:${region.generation}:${fromRow}-${toRow}:${control}`;
  tracker.multiPatternEdit('Live chop', (song) => {
    indices.forEach((index, n) => { song.patterns[index] = out[n]; });
  }, instruments, keyFor?.(base));
  return kept;
}

export interface ChopRange {
  /** Null when the current pattern was not made by Generate: the strip hides. */
  target: ChopTarget | null;
  label: string;
  /** The options the range's first beat plays under. */
  settings: ChopOptions | null;
  /** Hand-edited and locked rows in the range, kept by every change. */
  keptCount: number;
  /** The lane the slice lane shows: the one under the cursor, else the first. */
  lane: number;
  /** One step per row of the range on that lane. */
  steps: ChopLaneStep[];
  /** Merge `change` into the range; bursts collapse to one write per animation frame. */
  apply: (control: string, change: ChopOverride) => void;
  /** Hold to Compare: play the range's Original chop until endCompare puts the patterns back. */
  startCompare: () => void;
  endCompare: () => void;
}

export function useChopRange(): ChopRange {
  const patterns = useTrackerStore((s) => s.patterns);
  const patternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const selection = useCursorStore((s) => s.selection);
  const gesture = useRef<ReturnType<typeof createGestureKey> | null>(null);
  gesture.current ??= createGestureKey();
  const pending = useRef<{ control: string; change: ChopOverride } | null>(null);
  const scheduled = useRef(false);
  const running = useRef(false);

  useEffect(() => { gesture.current?.retire(); }, [selection, patternIndex]);

  const target = chopTarget(patterns, patternIndex, selection);

  const flush = async () => {
    scheduled.current = false;
    if (running.current) return; // the running loop takes the pending change
    running.current = true;
    try {
      while (pending.current) {
        const { control, change } = pending.current;
        pending.current = null;
        await writeChopChange(change, control, (base) => gesture.current!.take(base));
      }
    } catch (error) {
      notify.error(`Live chop failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      running.current = false;
    }
  };

  // The lane under the cursor, else the first lane.
  const cursorChannel = useCursorStore((s) => s.cursor.channelIndex);
  const lane = Math.max(0, target?.region.channels.indexOf(cursorChannel) ?? 0);
  const restore = useRef<(() => void) | null>(null);
  const startCompare = () => { if (target && !restore.current) restore.current = chopCompare(target); };
  const endCompare = () => { restore.current?.(); restore.current = null; };
  useEffect(() => () => { restore.current?.(); restore.current = null; }, []);

  const apply = (control: string, change: ChopOverride) => {
    pending.current = { control, change: { ...pending.current?.change, ...change } };
    if (scheduled.current) return;
    scheduled.current = true;
    requestAnimationFrame(() => { void flush(); });
  };

  return {
    target,
    label: target ? chopRangeLabel(target.region, target.fromRow, target.toRow) : '',
    settings: target ? chopRangeSettings(target.region, target.fromRow) : null,
    keptCount: target ? chopKeptRows(patterns, target).length : 0,
    lane,
    steps: target ? chopLaneSteps(target.indices.map((i) => patterns[i]), target.fromRow, target.toRow, lane) : [],
    apply,
    startCompare,
    endCompare,
  };
}
