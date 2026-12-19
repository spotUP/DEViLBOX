/**
 * MaximumEffectEncoder - the Maximum Effect (Wanted Team "MaximumEffect", MAX.<name>) note word codec.
 *
 * An event starts with a 2-byte note word `1iiiiiii nnnnnnnk` (third-party/nuade/players/maximumeffect/mxe_module.c):
 * bit 15 set, 7-bit instrument, byte offset into the 36-word period table (even), bit 0 = keep volume. The grid
 * note is the one that plays the table's period (periodToGridNote). Instrument 0 is shown as 1. This codec covers the
 * note word only; the commands behind it are shown and written by MaximumEffectParser (effectPatches).
 * The stored word (bit 15, keep-volume bit, untouched fields) is the source of truth for an unedited cell.
 */
import type { TrackerCell } from '@/types';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { registerPatternEncoder } from '../UADEPatternEncoder';

/** The replayer's period table (mxe_module.c mxe_period), indexed by the note word's byte offset / 2. */
export const MXE_PERIODS: readonly number[] = [
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,
  428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
];
const GRID_NOTES = MXE_PERIODS.map(periodToGridNote);

export function decodeMaximumEffectCell(raw: Uint8Array): TrackerCell {
  const idx = (raw[1] & 0xfe) >> 1;
  return {
    note: GRID_NOTES[idx] ?? 0, instrument: (raw[0] & 0x7f) + 1, volume: 0,
    effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, period: (raw[0] << 8) | raw[1],
  };
}

export function encodeMaximumEffectCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const word = stored ? (stored[0] << 8) | stored[1] : ((cell.period ?? 0x8000) & 0xffff);
  const was = decodeMaximumEffectCell(new Uint8Array([word >> 8, word & 0xff]));
  let out = word | 0x8000;
  const idx = GRID_NOTES.indexOf(cell.note);
  if (idx >= 0 && cell.note !== was.note) out = (out & 0xff01) | (idx << 1);
  if (cell.instrument >= 1 && cell.instrument <= 128 && cell.instrument !== was.instrument) out = (out & 0x80ff) | ((cell.instrument - 1) << 8);
  return new Uint8Array([out >> 8, out & 0xff]);
}

registerPatternEncoder('maximumEffect', () => encodeMaximumEffectCell);
