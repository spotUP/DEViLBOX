import { useTrackerStore } from '@stores/useTrackerStore';
import { setCellInPattern } from '@stores/tracker/patternEditActions';
import { bakeChordInstrument, ensureNoteColumns } from './chordWriters';
import type { ChordPlan } from './planner';

/**
 * Write an available plan into the current pattern as one undo step.
 * Bakes (mode bakedSample) and note-column counts happen first: they create instruments and
 * change channel layout, which are not pattern cells. Returns false when nothing was written.
 */
export async function applyChordProgressionPlan(plan: ChordPlan): Promise<boolean> {
  if (!plan.available) return false;

  const bakedIds: number[] = [];
  for (const b of plan.bakes) {
    const baked = await bakeChordInstrument(plan.instrument, b.notes, b.chordShort, b.rootNote);
    if (!baked) return false; // status line already says why
    bakedIds.push(baked.id);
  }
  if (plan.noteColumnsNeeded) {
    for (const ch of plan.channels) ensureNoteColumns(ch, plan.noteColumnsNeeded);
  }

  useTrackerStore.getState().bulkBlockEdit(plan.label, (pattern) => {
    for (const w of plan.writes) {
      const cell = w.bakeIndex !== undefined ? { ...w.cell, instrument: bakedIds[w.bakeIndex] } : w.cell;
      setCellInPattern(pattern, w.channel, w.row, cell);
    }
  });
  return true;
}
