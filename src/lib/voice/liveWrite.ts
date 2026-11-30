/**
 * liveWrite.ts - Hum to Pattern: the live take written into the pattern while
 * the singer is still singing (HUM-TO-PATTERN).
 *
 * No second pitch tracker and no second note writer: the live notes are the
 * live preview's (liveWindow.previewStep, SwiftF0 + segmenter), the cells are
 * writeToPattern.takeCells (the commit's own rules), and each cell goes in the
 * way record mode enters a note (columnPatchAt + setCell). Every preview step
 * writes only the rows whose cell changed since the last step, so a note the
 * segmenter revises is overwritten and a note it drops is cleared again. The
 * full-take pass on stop then rewrites the channel as one undo step (cleanup).
 */
import { useTrackerStore } from '@/stores/useTrackerStore';
import { columnPatchAt } from '@/lib/tracker/columnPatchAt';
import type { QuantisedNote } from './quantise';
import { getActiveFormatLimits } from '@/lib/formatCompatibility';
import { planTakeSegments, takeCells, type TakeSegment, type WriteTarget } from './writeToPattern';

export interface LiveCellWrite {
  row: number;
  note: number;
  instrument: number;
  volume: number;
}

/**
 * The cell writes that bring the pattern from `written` (row -> note this take
 * wrote so far) to `rows`. Rows the take never wrote are left alone, so a
 * live take does not clear the channel ahead of the singer.
 */
export function liveCellWrites(
  rows: readonly QuantisedNote[],
  target: WriteTarget,
  rowCount: number,
  written: ReadonlyMap<number, number>,
): LiveCellWrite[] {
  const out: LiveCellWrite[] = [];
  const take = takeCells(rows, target, rowCount);
  take.cells.forEach((cell, i) => {
    const row = take.startRow + i;
    if (cell.note !== 0 ? written.get(row) !== cell.note : written.has(row)) {
      out.push({ row, note: cell.note, instrument: cell.note ? cell.instrument : 0, volume: cell.note ? cell.volume : 0 });
    }
  });
  return out;
}

/**
 * A live take's place in the song: pinned to the pattern and position it
 * started on, so the editor can follow the take without moving its rows.
 * `appended` are the patterns the take added at the song end (owner decision
 * VNR-18 "Append patterns"); endLiveTake removes them again.
 */
export interface LiveTake {
  patternIndex: number;
  position: number;
  startRow: number;
  segments: TakeSegment[];
  appended: number[];
}

export function startLiveTake(startRow: number): LiveTake {
  const { patternOrder, currentPositionIndex, currentPatternIndex } = useTrackerStore.getState();
  const position = patternOrder[currentPositionIndex] === currentPatternIndex ? currentPositionIndex : patternOrder.indexOf(currentPatternIndex);
  return { patternIndex: currentPatternIndex, position, startRow, segments: [], appended: [] };
}

/**
 * Grow the take's span to cover `rowsNeeded` rows (from its start row) with the
 * commit's own plan (planTakeSegments), adding empty patterns and order entries
 * at the song end as the take passes them. Returns the span end in take rows
 * (the `rowCount` liveCellWrites takes). shortcut: stops at a pattern the take
 * already wrote earlier in the order (a repeat, the commit copies it); the stop
 * commit writes those rows.
 */
export function growLiveTake(take: LiveTake, rowsNeeded: number): number {
  const store = useTrackerStore.getState();
  const plan = planTakeSegments(store, take.patternIndex, take.position, take.startRow, rowsNeeded, getActiveFormatLimits());
  const segments: TakeSegment[] = [];
  for (const seg of plan) {
    if (seg.create?.kind === 'copy') break;
    if (seg.create) {
      const { addPattern, addToOrder } = useTrackerStore.getState();
      addPattern(useTrackerStore.getState().patterns[take.patternIndex].length);
      const index = useTrackerStore.getState().patterns.length - 1;
      if (index !== seg.patternIndex) break;
      addToOrder(index);
      take.appended.push(index);
      segments.push({ ...seg, create: null });
    } else segments.push(seg);
  }
  take.segments = segments;
  return take.startRow + segments.reduce((sum, seg) => sum + seg.rows, 0);
}

/**
 * Write `writes` (rows counted from the take's start pattern) on `channelIndex`
 * as record mode does, each in its segment's pattern, update `written` in
 * place, and move the editor to the pattern of the last row written.
 * shortcut: note, instrument and volume only (no effect columns); the stop
 * commit writes the effects.
 */
export function applyLiveWrites(take: LiveTake, writes: readonly LiveCellWrite[], channelIndex: number, written: Map<number, number>): void {
  const { setCell } = useTrackerStore.getState();
  let last: TakeSegment | null = null;
  for (const w of writes) {
    let offset = take.startRow;
    const seg = take.segments.find((s) => {
      if (w.row < offset + s.rows) return true;
      offset += s.rows;
      return false;
    });
    if (!seg) continue;
    const row = seg.fromRow + w.row - offset;
    setCell(channelIndex, row, columnPatchAt(channelIndex, row, 0, { note: w.note, instrument: w.instrument, volume: w.volume }), seg.patternIndex);
    if (w.note) written.set(w.row, w.note);
    else written.delete(w.row);
    if (w.note) last = seg;
  }
  // View only (no replayer seek): the take must not move a playing song
  if (last && last.position >= 0) useTrackerStore.getState().setCurrentPosition(last.position, true);
}

/** End a live take: remove the patterns it appended (no leftovers; the commit adds what it needs) and go back to its start position. */
export function endLiveTake(take: LiveTake): void {
  const store = useTrackerStore.getState();
  for (const index of [...take.appended].sort((a, b) => b - a)) store.deletePattern(index);
  take.appended = [];
  if (take.position >= 0) useTrackerStore.getState().setCurrentPosition(take.position, true);
  else useTrackerStore.getState().setCurrentPattern(take.patternIndex);
}
