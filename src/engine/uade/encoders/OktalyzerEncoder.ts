/**
 * OktalyzerEncoder - one Oktalyzer (.okt) pattern cell to and from a grid cell.
 *
 * Stored cell (4 bytes in a PBOD chunk): note 1-36 (0 = none), sample number from 0 (read only beside a note),
 * command, argument. The commands are the base-36 letters of the editor, as the player runs them
 * (third-party/nuade/players/oktalyzer/oktalyzer.c do_channel_effect): 1 2 slides, A B C arpeggios (10-12), D H L U note
 * steps (13 17 21 30), F filter (15), O V volume (24 31), P position (25), R release (27), S speed (28).
 * A command with an exact standard effect shows as that effect; the others keep their own id (OKT_FX).
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { OKT_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';

interface GridEffect { effTyp: number; eff: number }

/** Commands whose argument the grid keeps as it is: command, grid effect. */
const VERBATIM: ReadonlyArray<readonly [number, number]> = [
  [1, 0x01], // period down per tick = pitch up
  [2, 0x02],
  [10, OKT_FX.arpeggio1], [11, OKT_FX.arpeggio2], [12, OKT_FX.arpeggio3],
  [13, OKT_FX.noteDownTick], [17, OKT_FX.noteUpLine], [21, OKT_FX.noteDownLine], [30, OKT_FX.noteUpTick],
  [24, OKT_FX.oldVolume], [27, OKT_FX.release],
];
const GRID_OF = new Map(VERBATIM);
const COMMAND_OF = new Map(VERBATIM.map(([cmd, effTyp]) => [effTyp, cmd]));

/** V: 0-0x40 sets the volume, then four ranges of 16: down and up per tick, down and up once per line. */
function volumeEffect(data: number): GridEffect | null {
  if (data <= 0x40) return { effTyp: 0x0C, eff: data };
  const amount = data & 0x0F;
  if (amount === 0) return null;
  switch (data >> 4) {
    case 4: return { effTyp: 0x0A, eff: amount };
    case 5: return { effTyp: 0x0A, eff: amount << 4 };
    case 6: return { effTyp: 0x0E, eff: 0xB0 | amount };
    case 7: return { effTyp: 0x0E, eff: 0xA0 | amount };
    default: return null;
  }
}

/** Oktalyzer command to the grid's effect (the one table the parser and the encoder both read). */
function mapOKTEffect(cmd: number, data: number): GridEffect {
  if (cmd === 0 && data === 0) return { effTyp: 0, eff: 0 };
  const verbatim = GRID_OF.get(cmd);
  if (verbatim !== undefined) return { effTyp: verbatim, eff: data };
  const nothing = { effTyp: OKT_FX.nothing, eff: data };
  switch (cmd) {
    case 15: return { effTyp: 0x0E, eff: data ? 0x00 : 0x01 }; // E00 = filter on
    case 25: return { effTyp: 0x0B, eff: (data >> 4) * 10 + (data & 0x0F) };
    case 28: return data & 0x0F ? { effTyp: 0x0F, eff: data & 0x0F } : nothing;
    case 31: return volumeEffect(data) ?? nothing;
    default: return nothing;
  }
}

/** The command that plays a grid effect; none for an effect Oktalyzer does not have. */
function reverseOKTEffect(effTyp: number, eff: number): { cmd: number; data: number } {
  const none = { cmd: 0, data: 0 };
  const verbatim = COMMAND_OF.get(effTyp);
  if (verbatim !== undefined) return { cmd: verbatim, data: eff };
  const hi = eff >> 4, lo = eff & 0x0F;
  switch (effTyp) {
    case 0x0A: return hi ? { cmd: 31, data: 0x50 | hi } : lo ? { cmd: 31, data: 0x40 | lo } : none;
    case 0x0B: {
      const tens = Math.min(15, Math.floor(eff / 10));
      return eff - tens * 10 > 15 ? none : { cmd: 25, data: (tens << 4) | (eff - tens * 10) };
    }
    case 0x0C: return { cmd: 31, data: Math.min(0x40, eff) };
    case 0x0E:
      if (hi === 0x0) return { cmd: 15, data: lo & 1 ? 0 : 1 };
      if (hi === 0xA && lo) return { cmd: 31, data: 0x70 | lo };
      if (hi === 0xB && lo) return { cmd: 31, data: 0x60 | lo };
      return none;
    case 0x0F: return eff >= 1 && eff <= 15 ? { cmd: 28, data: eff } : none;
    default: return none;
  }
}

/** Stored 4 bytes to the grid cell: the grid note is the stored note + 12 (period 428 = C-2), the instrument the stored sample + 1. */
export function decodeOktalyzerCell(bytes: Uint8Array): TrackerCell {
  const { effTyp, eff } = mapOKTEffect(bytes[2], bytes[3]);
  return { note: bytes[0] === 0 ? 0 : bytes[0] + 12, instrument: bytes[0] || bytes[1] ? bytes[1] + 1 : 0, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 };
}

/**
 * Grid cell to the stored 4 bytes. `stored` (the cell's current bytes, layout.encodeOverStored) keeps what the grid
 * cannot show: an effect command the grid has no code for survives an edit of the note, and an unedited cell
 * re-encodes to its own bytes.
 */
function encodeOktalyzerCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const out = new Uint8Array(4);
  const was = stored && stored.length >= 4 ? decodeOktalyzerCell(stored) : null;
  const note = cell.note ?? 0;
  const eff = reverseOKTEffect(cell.effTyp ?? 0, cell.eff ?? 0);
  out[0] = was && was.note === note ? stored![0] : (note > 12 ? (note - 12) & 0xFF : 0);
  out[1] = Math.max(0, (cell.instrument ?? 0) - 1) & 0xFF;
  if (was && was.effTyp === (cell.effTyp ?? 0) && was.eff === (cell.eff ?? 0)) {
    out[2] = stored![2]; out[3] = stored![3];
  } else {
    out[2] = eff.cmd & 0xFF; out[3] = eff.data & 0xFF;
  }
  return out;
}

registerPatternEncoder('oktalyzer', () => encodeOktalyzerCell);

export { encodeOktalyzerCell };
