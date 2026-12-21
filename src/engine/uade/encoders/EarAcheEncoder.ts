/**
 * EarAcheEncoder - EarAche (.ea) grid cell codec (third-party/nuade/players/earache/ea_module.c).
 *
 * The row table (header word 0, offset 0x18 after the "EASO" mark) holds 8-byte rows, one 2-byte cell [note, instrument]
 * per voice. note = index into the player's period table k_periods (1..70, 0 = none): index 37 plays period 428, so the
 * grid note is the pitch of that period (index - 12, C-2 for 37). Indexes 60..70 all play period 113 (B-3); 61..70 show
 * B-3 and keep their index in effTyp. instrument = instrument table index, grid instrument = index + 1. A cell the grid
 * cannot show (an instrument byte with no note, or a note above the table) is carried raw: effTyp = first byte, eff =
 * second byte. Measured against the player: earAcheTickExactNuade.test.ts.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

/** Entries of k_periods, and the first of those that play its shortest period. */
const EA_MAX_NOTE = 70;
const EA_TOP_NOTE = 60;
/** Table index minus grid pitch: k_periods[37] is 428, pitch 25 (periodNotes.ts). */
const EA_PITCH_OFFSET = 12;

export function decodeEarAcheCell(b: ArrayLike<number>): TrackerCell {
  const shown = b[0] >= 1 && b[0] <= EA_MAX_NOTE;
  const raw = !shown || b[0] > EA_TOP_NOTE;
  return {
    note: shown ? pitchToNoteValue(Math.min(b[0], EA_TOP_NOTE) - EA_PITCH_OFFSET) : 0,
    instrument: shown ? b[1] + 1 : 0,
    volume: 0,
    effTyp: raw ? b[0] : 0,
    eff: shown ? 0 : b[1],
    effTyp2: 0,
    eff2: 0,
  };
}

/** A note above B-3 is written as B-3, the highest pitch the player has. */
export function encodeEarAcheCell(c: TrackerCell): Uint8Array {
  const effTyp = (c.effTyp ?? 0) & 0xff;
  const pitch = noteValueToPitch(c.note ?? 0);
  if (pitch === null) return Uint8Array.of(effTyp, (c.eff ?? 0) & 0xff);
  let index = Math.min(EA_TOP_NOTE, Math.max(1, pitch + EA_PITCH_OFFSET));
  if (index === EA_TOP_NOTE && effTyp > EA_TOP_NOTE && effTyp <= EA_MAX_NOTE) index = effTyp;
  return Uint8Array.of(index, Math.max(0, (c.instrument ?? 0) - 1) & 0xff);
}

registerPatternEncoder('earAche', () => encodeEarAcheCell);
