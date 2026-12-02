import { noteToDMIndex } from '@/lib/import/formats/DigitalMugicianNotes';

/**
 * The replayer's note byte a MIDI key plays. The grid shows the typed note byte (grid note = key - 11),
 * as the Digital Mugician editor does; the replayer adds the instrument's finetune group itself.
 */
export function dmNoteForKey(midi: number): number {
  return noteToDMIndex(midi - 11);
}
