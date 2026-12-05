import type { NoteColumnCell } from '@/lib/tracker/noteColumns';

/**
 * A chord as one cell with note columns: lowest note in the primary column, the rest in
 * extraNotes, every extra column on `instrument`. Shared by Insert Chord and the chord
 * progression planner.
 */
export function chordColumnsPatch(notes: readonly number[], instrument: number): { note: number; extraNotes: NoteColumnCell[] } {
  return { note: notes[0], extraNotes: notes.slice(1).map((note) => ({ note, instrument })) };
}
