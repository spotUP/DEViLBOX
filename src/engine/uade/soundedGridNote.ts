/**
 * The pitch a typed cell sounds at: typed note + the layout's playTranspose (docs/FORMAT_TYPED_NOTE_GRID.md rule 3).
 * playTranspose is in the format's own note steps: semitones for most formats, period-index steps for SidMon 1 and
 * Delta Music 1 (their period tables are not one semitone per index), so those go through the index and back.
 * Delta Music 1 names note bytes 1..24 C-0 (they play below it), so its index comes from the stored cell's exact
 * byte (`period` carrier, from layout.decodeCell) when given, and its result is a pitch (1 = C-0, linear below it).
 * Future Composer's period table is not linear past index 47 (113 padding, then a low octave), so its typed byte
 * (grid note - 13) + transpose goes through the table too.
 * SunTronic's transpose is subtracted from the period-table index (a lower index is a higher note).
 * MED keeps its own helper (medSoundedNote.ts): its sounded note also folds octaves per instrument.
 */
import type { TrackerCell } from '@/types';
import type { UADEPatternLayout, UADEVariablePatternLayout } from './UADEPatternEncoder';
import { sm1IndexToXM, xmToSm1Index } from './encoders/SidMon1Encoder';
import { DM1_PERIODS, dm1IndexToNote, noteToDM1Index } from '@/lib/import/formats/DeltaMusic1Notes';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { fcPeriodIdxToXM } from '@/lib/import/formats/FCNotes';
import { noteToSunPitch, sunPitchToNote } from '@/lib/import/formats/SunTronicV13';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

export function soundedGridNote(
  layout: UADEPatternLayout | UADEVariablePatternLayout | undefined,
  note: number, pattern: number, row: number, channel: number,
  stored?: Partial<TrackerCell>,
): number {
  const t = layout?.playTranspose?.(pattern, row, channel) ?? 0;
  if (!isPitchedNote(note)) return note;
  // shortcut: the octave below C-0 (stored -12..-1) keeps its value in the three table formats; their helpers index
  // from C-0 up. Upgrade when one of them stores a low-octave note.
  if (note < 0 && (layout?.formatId === 'deltaMusic1' || layout?.formatId === 'futureComposer' || layout?.formatId === 'sidmon1')) return note;
  if (layout?.formatId === 'deltaMusic1') {
    // The stored byte counts only while it still names the grid note (an edited cell drops it).
    const byte = stored?.period && dm1IndexToNote(stored.period) === note ? stored.period : noteToDM1Index(note);
    const idx = (byte + t) & 0xff;
    return idx === 0 ? 0 : periodToPitch(DM1_PERIODS[Math.min(idx, DM1_PERIODS.length - 1)]);
  }
  if (layout?.formatId === 'futureComposer') {
    // A grid note with no typed byte already holds the sounded pitch (noteOffset null there).
    if ('noteOffset' in layout && layout.noteOffset?.(pattern, row, channel) === null) return note;
    return fcPeriodIdxToXM(note - 13 + t);
  }
  if (t === 0) return note;
  if (layout?.formatId === 'sidmon1') return sm1IndexToXM(xmToSm1Index(note) + t);
  if (layout?.formatId === 'sunTronic') {
    const pitch = noteToSunPitch(note);
    return pitch < 0 ? note : sunPitchToNote((pitch - t) & 0xff);
  }
  // Through the pitch: stored values skip 0 (empty), so a transpose across C-0 must not count it as a step.
  return pitchToNoteValue(noteValueToPitch(note)! + t);
}
