import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { dm2ByteToNote, noteToDm2Byte } from '@/engine/uade/encoders/DeltaMusic2Encoder';

/**
 * The replayer's note (a period-table index, 1-84; the track transpose is 0 for a key) a MIDI key
 * plays: the byte the grid would store for the same key, or the nearest end of the table outside it.
 * `wave` = dm2WaveShift of the instrument.
 */
export function dm2NoteForKey(midi: number, wave = 0): number {
  const note = midiToNoteValue(midi);
  return noteToDm2Byte(note, wave) || (note !== 0 && note < dm2ByteToNote(1, wave) ? 1 : 84);
}
