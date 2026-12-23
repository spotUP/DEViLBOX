import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { noteToDM1Index } from '@/lib/import/formats/DeltaMusic1Notes';

/**
 * The replayer's note (a period-table index; the track transpose is 0 for a key) a MIDI key plays: the byte the
 * grid stores for the same key, or the nearest end of the table outside it. `wave` = dm1WaveShift of the instrument.
 */
export function dm1NoteForKey(midi: number, wave = 0): number {
  return noteToDM1Index(midiToNoteValue(midi), wave);
}
