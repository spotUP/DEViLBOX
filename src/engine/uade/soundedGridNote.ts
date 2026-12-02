/**
 * The grid note a typed cell sounds at: typed note + the layout's playTranspose (docs/FORMAT_TYPED_NOTE_GRID.md rule 3).
 * playTranspose is in the format's own note steps: semitones for most formats, period-index steps for SidMon 1 and
 * Delta Music 1 (their period tables are not one semitone per index), so those go through the index and back.
 * MED keeps its own helper (medSoundedNote.ts): its sounded note also folds octaves per instrument.
 */
import type { UADEPatternLayout, UADEVariablePatternLayout } from './UADEPatternEncoder';
import { sm1IndexToXM, xmToSm1Index } from './encoders/SidMon1Encoder';
import { dm1IndexToNote, noteToDM1Index } from '@/lib/import/formats/DeltaMusic1Notes';

export function soundedGridNote(
  layout: UADEPatternLayout | UADEVariablePatternLayout | undefined,
  note: number, pattern: number, row: number, channel: number,
): number {
  const t = layout?.playTranspose?.(pattern, row, channel) ?? 0;
  if (note <= 0 || note >= 97 || t === 0) return note;
  if (layout?.formatId === 'sidmon1') return sm1IndexToXM(xmToSm1Index(note) + t);
  if (layout?.formatId === 'deltaMusic1') return dm1IndexToNote((noteToDM1Index(note) + t) & 0xff);
  return note + t;
}
