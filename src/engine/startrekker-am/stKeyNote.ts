import { noteToPeriod } from '@/lib/amiga/periodNotes';

/**
 * The Amiga period a MOD keyboard key plays for StarTrekker AM: the grid note the key stands for (key - 11)
 * in the one Amiga naming (period 428 = C-2 = note 25, periodNotes.ts), the period a cell with that note has.
 * Keys outside ProTracker's C-1..B-3 get the extended table's period (C-0..B-5): the replayer's note-on takes any
 * 12-bit period (an AM voice shifts it by its period shift), and an empty song types at octave 4, so a key there
 * must sound. 0 only outside the table.
 */
export function stPeriodForKey(midi: number): number {
  return noteToPeriod(midi - 11);
}
