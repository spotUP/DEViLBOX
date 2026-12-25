/**
 * The pitch a typed cell sounds at: typed note + the layout's playTranspose (docs/FORMAT_TYPED_NOTE_GRID.md rule 3).
 * playTranspose is in the format's own note steps: semitones for most formats, period-index steps for SidMon 1 and
 * Delta Music 1 (their period tables are not one semitone per index), so those go through the index and back.
 * Delta Music 1 names a note by the instrument that plays it (a wave sounds two octaves above its period's name), so
 * callers hand the cell: its instrument picks the names, its exact byte (`period`, from layout.decodeCell) the index.
 * Future Composer's period table is not linear past index 47 (113 padding, then a low octave), so its typed byte
 * (grid note - 13) + transpose goes through the table too.
 * SunTronic's transpose is subtracted from the period-table index (a lower index is a higher note).
 * MED keeps its own helper (medSoundedNote.ts): its sounded note also folds octaves per instrument. MMDC reports that
 * helper's result as its playTranspose (MMDCParser.ts).
 */
import type { TrackerCell } from '@/types';
import type { UADEPatternLayout, UADEVariablePatternLayout } from './UADEPatternEncoder';
import { sm1IndexToXM, xmToSm1Index } from './encoders/SidMon1Encoder';
import { fcPeriodIdxToXM } from '@/lib/import/formats/FCNotes';
import { noteToSunPitch, sunPitchToNote } from '@/lib/import/formats/SunTronicV13';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

export function soundedGridNote(
  layout: UADEPatternLayout | UADEVariablePatternLayout | undefined,
  note: number, pattern: number, row: number, channel: number,
  stored?: Partial<TrackerCell>,
): number {
  const t = layout?.playTranspose?.(pattern, row, channel) ?? 0;
  if (layout?.formatId === 'sunTronic' && t !== 0) {
    // Before the pitch check: the table's three lowest entries are named below the grid's own notes (b_2 .. a_2).
    const pitch = noteToSunPitch(note);
    return pitch < 0 ? note : sunPitchToNote((pitch - t) & 0xff);
  }
  if (!isPitchedNote(note)) return note;
  // shortcut: the octave below C-0 (stored -12..-1) keeps its value in these two table formats; their helpers index
  // from C-0 up. Upgrade when one of them stores a low-octave note.
  if (note < 0 && (layout?.formatId === 'futureComposer' || layout?.formatId === 'sidmon1')) return note;
  if (layout?.formatId === 'deltaMusic1' && 'storeNote' in layout) {
    const named = (cell: Partial<TrackerCell>) => layout.playedNote?.(pattern, row, channel, cell, stored?.instrument);
    // The stored byte counts only while it still names the grid note (an edited cell drops it).
    const byte = stored?.period && named(stored) === note ? stored.period : layout.storeNote?.(pattern, row, channel, note, stored?.instrument)?.period;
    return byte === undefined ? note : named({ period: (byte + t) & 0xff }) ?? 0;
  }
  if (layout?.formatId === 'futureComposer') {
    // A grid note with no typed byte already holds the sounded pitch (noteOffset null there).
    if ('noteOffset' in layout && layout.noteOffset?.(pattern, row, channel) === null) return note;
    return fcPeriodIdxToXM(note - 13 + t);
  }
  if (t === 0) return note;
  if (layout?.formatId === 'sidmon1') return sm1IndexToXM(xmToSm1Index(note) + t);
  // Through the pitch: stored values skip 0 (empty), so a transpose across C-0 must not count it as a step.
  return pitchToNoteValue(noteValueToPitch(note)! + t);
}
