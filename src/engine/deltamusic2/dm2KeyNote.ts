import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { noteToDm2Byte } from '@/engine/uade/encoders/DeltaMusic2Encoder';

/**
 * The replayer's note (a period-table index, 1-84; the track transpose is 0 for a key) a MIDI key
 * plays: the byte the grid would store for the same key, or the table's last index above it.
 */
export function dm2NoteForKey(midi: number): number {
  return noteToDm2Byte(midiToNoteValue(midi)) || 84;
}
