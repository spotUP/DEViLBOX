/**
 * SynthPackEncoder - the SynthPack (Wanted Team "OBISYNTHPACK", .osp) Longs-layout note-list event codec.
 *
 * An event is 6 bytes `note, volume, instrument, effect, row, param` (third-party/nuade/players/synthpack/sp_longs.c).
 * `note` indexes the player's 72-entry period table in which index 24 (period 856) is C-1, so grid note = index - 11
 * (period 1712 = grid 1). Volume 0 is a release whatever the note byte is (grid note off). The index is kept in the invisible
 * `period` field so an unedited cell re-encodes to its stored bytes; the row byte always comes from the stored event.
 * The grid shows the stored values; the column's note_shift / instrument_shift (pattern line) and the set's instrument
 * transpose are the layout's playTranspose / playInstrumentTranspose.
 */
import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';

const OFFSET = 11;
const VOL = 0x10; // cell.volume = 0x10 + stored volume (0..0x40)

export function decodeSynthPackCell(raw: Uint8Array): TrackerCell {
  const release = raw[1] === 0;
  return {
    note: release ? NOTE_OFF_VALUE : raw[0] >= 12 && raw[0] - OFFSET <= 72 ? raw[0] - OFFSET : 0,
    instrument: raw[2], volume: release || raw[1] > 0x40 ? 0 : VOL + raw[1],
    effTyp: raw[3], eff: raw[5], effTyp2: 0, eff2: 0, period: raw[0],
  };
}

export function encodeSynthPackCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const s = stored ?? new Uint8Array(6);
  const tail = [cell.instrument & 0xff, (cell.effTyp ?? 0) & 0xff, s[4], (cell.eff ?? 0) & 0xff];
  const released = s[1] === 0;
  if (cell.note === NOTE_OFF_VALUE) return new Uint8Array([stored && released ? s[0] : 0xff, 0, ...tail]);
  const keep = stored ? s[0] : (cell.period ?? 0);
  const note = cell.note && cell.note !== keep - OFFSET ? cell.note + OFFSET : keep;
  // A note typed on a release needs a volume, or the player releases the voice again.
  const vol = (cell.volume ?? 0) >= VOL ? Math.min(0x40, cell.volume - VOL) : released && cell.note ? 0x40 : s[1];
  return new Uint8Array([note, vol, ...tail]);
}

registerPatternEncoder('synthPack', () => encodeSynthPackCell);
