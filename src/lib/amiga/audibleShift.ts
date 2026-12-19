/**
 * Semitones between the periodNotes.ts name of a period and the pitch heard when a looped wave of
 * `loopBytes` bytes plays at that period. The names assume a recorded sample; a loop of L bytes is one
 * cycle and sounds at AMIGA_PAL_FREQUENCY / (period * L) Hz. 0 for a one-shot sample (no loop).
 */
import { noteToPeriod, PT_FIRST_NOTE } from './periodNotes';
import { xmNoteToMidi } from '@/lib/xmConversions';
import { freqToMidi } from '@/engine/mame/MAMEPitchUtils';
import { AMIGA_PAL_FREQUENCY } from '@/engine/replayer/PeriodTables';

export function audibleShift(loopBytes: number): number {
  if (loopBytes <= 0) return 0;
  const named = xmNoteToMidi(PT_FIRST_NOTE) ?? 0;
  const heard = freqToMidi(AMIGA_PAL_FREQUENCY / (noteToPeriod(PT_FIRST_NOTE) * loopBytes));
  return Math.round(heard - named);
}
