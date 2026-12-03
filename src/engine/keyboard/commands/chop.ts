/**
 * Chop Commands - per-hit edits inside a generated chop pattern (Pattern.chopRegion)
 *
 * Next / Previous Slice step the hit under the cursor, or every hit in the selection, to the neighbouring
 * slice and audition the row. The cell is edited directly, so it reads as hand-edited and a later range
 * regenerate keeps it. One undo step per command.
 */

import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { useUIStore } from '@stores/useUIStore';
import { chopCellSlice, stepChopSlice } from '@/lib/audio/chopRegion';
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

function stepSlice(delta: 1 | -1, target?: ChopTarget): boolean {
  const store = useTrackerStore.getState();
  const index = store.currentPatternIndex;
  const region = store.patterns[index]?.chopRegion;
  const hits = chopHits(store.patterns[index], target);
  if (!region || hits.length === 0) return false;
  const label = delta > 0 ? 'Next Slice' : 'Previous Slice';
  store.multiPatternEdit(label, (song) => {
    for (const { channel, row } of hits) {
      const cell = song.patterns[index]?.channels[channel]?.rows[row];
      if (cell) stepChopSlice(region, cell, delta);
    }
  });
  playRow();
  useUIStore.getState().setStatusMessage(hits.length === 1 ? label : `${label}: ${hits.length} hits`, false, 1000);
  return true;
}

/** Step the hit (or every selected hit) to the next slice, wrapping after the last. */
export const chopNextSlice = (target?: ChopTarget): boolean => stepSlice(1, target);
/** Step the hit (or every selected hit) to the previous slice, wrapping before the first. */
export const chopPreviousSlice = (target?: ChopTarget): boolean => stepSlice(-1, target);
