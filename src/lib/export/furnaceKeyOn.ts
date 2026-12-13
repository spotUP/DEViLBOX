import { convertFurnaceNoteValue, type FurnacePatternCell } from '../import/formats/furnace/FurnacePatternParser';

/**
 * Furnace chan.keyOn (playback.cpp): false at channel start, set by a note, cleared by a note off or note release row;
 * a macro release (and an EC cut) leaves it. A note while key is off clears the sticky 00 arp before that row's effects
 * run (playback.cpp 887-896) on channels whose dispatch keyOffAffectsArp() is true, so a 00 on the same row still applies.
 * Call once per row of the channel, in play order; returns true when this row's note clears the 00 arp on such a chip.
 * shortcut: an EC cut inside a porta with noteOffResetsSlides also drops keyOn in Furnace; not modelled.
 */
export function keyOffClearsArp(st: { keyOn: boolean }, cell: FurnacePatternCell | undefined): boolean {
  if (!cell || (cell.note === 0 && cell.octave === 0)) return false;
  const nv = convertFurnaceNoteValue(cell);
  if (nv === 253 || nv === 254) { st.keyOn = false; return false; }
  if (nv === 255 || cell.note < 0 || cell.note >= 180) return false;
  const clear = !st.keyOn;
  st.keyOn = true;
  return clear;
}
