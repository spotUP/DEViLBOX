/**
 * Chop Commands - per-hit edits inside a generated chop pattern (Pattern.chopRegion)
 *
 * Next / Previous Slice step the hit under the cursor, or every hit in the selection, to the neighbouring
 * slice and audition the row. The cell is edited directly, so it reads as hand-edited and a later range
 * regenerate keeps it. One undo step per command.
 *
 * Reverse and Retrigger toggle the same hits: the slice's reverse instrument (made on demand through the
 * Generate store path, inside the undo step) and the E9x retrigger a generated roll plays.
 */

import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { useUIStore } from '@stores/useUIStore';
import { chopCellSlice, stepChopSlice, toggleChopRetrig, toggleChopReverse, type ChopRegionCore } from '@/lib/audio/chopRegion';
import { chopGenerationIndices, withChopInstruments } from '@/lib/audio/chopRegionLive';
import { makeChopInstruments, type ChopTarget as ChopRange } from '@/hooks/tracker/useChopRange';
import { CHOP_ROWS_PER_PATTERN } from '@/lib/audio/BreakPatternGenerator';
import type { InstrumentChange } from '@stores/useHistoryStore';
import type { TrackerCell } from '@/types/tracker';
import { playRow } from './playRow';
import type { Pattern } from '@/types/tracker';

/** A cell the menu was opened on; without one the command acts on the cursor. */
export interface ChopTarget { channel: number; row: number }

/** Channel/row pairs a chop command acts on: the selection, else the target or cursor cell. */
function chopCells(target?: ChopTarget): ChopTarget[] {
  const { selection, cursor } = useCursorStore.getState();
  if (!selection) return [target ?? { channel: cursor.channelIndex, row: cursor.rowIndex }];
  const cells: ChopTarget[] = [];
  const [c0, c1] = [Math.min(selection.startChannel, selection.endChannel), Math.max(selection.startChannel, selection.endChannel)];
  const [r0, r1] = [Math.min(selection.startRow, selection.endRow), Math.max(selection.startRow, selection.endRow)];
  for (let channel = c0; channel <= c1; channel++) for (let row = r0; row <= r1; row++) cells.push({ channel, row });
  return cells;
}

/** The cells of `pattern` the command would change: lane channels of its chop region holding a slice hit. */
function chopHits(pattern: Pattern | undefined, target?: ChopTarget): ChopTarget[] {
  const region = pattern?.chopRegion;
  if (!pattern || !region) return [];
  return chopCells(target).filter(({ channel, row }) => {
    const cell = pattern.channels[channel]?.rows[row];
    return region.channels.includes(channel) && cell !== undefined && chopCellSlice(region, cell) !== null;
  });
}

/** True when a chop command has a hit to act on (menu enable state). */
export function hasChopHit(target?: ChopTarget): boolean {
  const { patterns, currentPatternIndex } = useTrackerStore.getState();
  return chopHits(patterns[currentPatternIndex], target).length > 0;
}

/** Apply `edit` to every hit as one undo step and audition the row; `records` replaces the region records first. */
function editHits(
  label: string, index: number, hits: ChopTarget[], edit: (region: ChopRegionCore, cell: TrackerCell) => boolean,
  records?: { indices: number[]; patterns: Pattern[] }, instruments?: InstrumentChange[],
): void {
  const store = useTrackerStore.getState();
  let changed = 0;
  store.multiPatternEdit(label, (song) => {
    records?.indices.forEach((i, n) => { song.patterns[i].chopRegion = records.patterns[n].chopRegion; });
    const region = song.patterns[index]?.chopRegion;
    if (!region) return;
    for (const { channel, row } of hits) {
      const cell = song.patterns[index]?.channels[channel]?.rows[row];
      if (cell && edit(region, cell)) changed++;
    }
  }, instruments);
  playRow();
  useUIStore.getState().setStatusMessage(changed === 1 ? label : `${label}: ${changed} hits`, false, 1000);
}

function stepSlice(delta: 1 | -1, target?: ChopTarget): boolean {
  const store = useTrackerStore.getState();
  const index = store.currentPatternIndex;
  const hits = chopHits(store.patterns[index], target);
  if (hits.length === 0) return false;
  editHits(delta > 0 ? 'Next Slice' : 'Previous Slice', index, hits, (region, cell) => stepChopSlice(region, cell, delta));
  return true;
}

/** Step one hit of pattern `index` (the slice lane click), as one undo step. */
export function chopStepHitAt(index: number, hit: ChopTarget, delta: 1 | -1): boolean {
  const pattern = useTrackerStore.getState().patterns[index];
  if (chopHits(pattern, hit).length === 0) return false;
  editHits(delta > 0 ? 'Next Slice' : 'Previous Slice', index, [hit], (region, cell) => stepChopSlice(region, cell, delta));
  return true;
}

/** Step the hit at generation row `row` of lane `lane` of the range to the next slice (the slice lane click). */
export function chopStepLaneHit(range: ChopRange, lane: number, row: number): boolean {
  const index = range.indices[Math.floor(row / CHOP_ROWS_PER_PATTERN)];
  const channel = range.region.channels[lane];
  if (index === undefined || channel === undefined) return false;
  return chopStepHitAt(index, { channel, row: row % CHOP_ROWS_PER_PATTERN }, 1);
}

/** Step the hit (or every selected hit) to the next slice, wrapping after the last. */
export const chopNextSlice = (target?: ChopTarget): boolean => stepSlice(1, target);
/** Step the hit (or every selected hit) to the previous slice, wrapping before the first. */
export const chopPreviousSlice = (target?: ChopTarget): boolean => stepSlice(-1, target);

/** Toggle the E9x retrigger on the hit (or every selected hit). */
export function chopToggleRetrigger(target?: ChopTarget): boolean {
  const store = useTrackerStore.getState();
  const index = store.currentPatternIndex;
  const hits = chopHits(store.patterns[index], target);
  if (hits.length === 0) return false;
  editHits('Retrigger', index, hits, toggleChopRetrig);
  return true;
}

/**
 * Toggle reverse on the hit (or every selected hit). Reverse slice instruments the record lacks are
 * made first and join the same undo step; every pattern of the generation learns them. Resolves to
 * false when there is no hit or the pattern changed while the instruments were made.
 */
export async function chopToggleReverse(target?: ChopTarget): Promise<boolean> {
  const { patterns, currentPatternIndex: index } = useTrackerStore.getState();
  const region = patterns[index]?.chopRegion;
  const hits = chopHits(patterns[index], target);
  if (!region || hits.length === 0) return false;
  const known = new Set(region.reverseInstrumentIds.map(([slice]) => slice));
  const missing = new Set<number>();
  for (const { channel, row } of hits) {
    const hit = chopCellSlice(region, patterns[index].channels[channel].rows[row]);
    if (hit && hit.mode !== 'reverse' && !known.has(hit.slice)) missing.add(hit.slice);
  }
  const { reverse, instruments } = await makeChopInstruments(region, { reverse: [...missing], forward: [] });
  const now = useTrackerStore.getState();
  if (now.currentPatternIndex !== index || now.patterns[index]?.chopRegion?.generation !== region.generation) return false;
  const indices = chopGenerationIndices(now.patterns, index);
  const records = { indices, patterns: withChopInstruments(indices.map((i) => now.patterns[i]), reverse, new Map()) };
  editHits('Reverse', index, hits, toggleChopReverse, records, instruments);
  return true;
}
