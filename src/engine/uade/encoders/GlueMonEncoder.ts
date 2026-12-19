/**
 * GlueMonEncoder — Encodes TrackerCell back to GlueMon pattern-stream bytes.
 *
 * GlueMon (GLUE magic) stores its song as a header + 4 synth-waveform tables +
 * a 64-entry pattern-pointer table, followed by contiguous fixed-length pattern
 * data. Each pattern is `rowsPerPattern` rows of 4 bytes — one byte per voice
 * (v0,v1,v2,v3). Per the GlueMon replayer (third-party/uade-3.05/players/GlueMon,
 * play routine at code 0x2c4): each byte is 0xFF = rest/hold, 0xFE = note-off
 * (clear voice period), a note index (→ period via the player's note table,
 * GLUE_PERIODS below), or — in the voice-3 lane — a command marker 0xC8-0xCF that selects
 * waveform/sample and sets period/length params. The bytes are a packed
 * command stream, not a clean note/effect cell, so the faithful byte-exact
 * inverse is a per-byte carrier.
 *
 * decodeCell (in GlueMonParser) shows the note the byte plays and stashes the exact
 * source byte in the invisible `period` carrier; this encoder reproduces it verbatim
 * while the cell still shows it, and encodes the shown note or marker otherwise.
 */

import type { TrackerCell } from '@/types';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { registerPatternEncoder } from '../UADEPatternEncoder';

/** 0xFF = rest / hold (no change to the voice). */
export const GLUE_REST = 0xff;

/** 0xFE = note-off (clears the voice period). */
const GLUE_NOTE_OFF = 0xfe;
/** The grid's note-off value. */
const GRID_NOTE_OFF = 97;

/**
 * The player's period table (49 words at file offset 0x6c0 of third-party/uade-3.05/players/GlueMon). The lookup at
 * 0x55e reads it with the note byte masked even and writes the word to AUDxPER; nothing transposes the note.
 */
const GLUE_PERIODS: readonly number[] = [
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1808,
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960, 904,
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 452,
  428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,
  214,
];
/** The grid note of each table entry: c_1 (below C-0) up to C-3. */
const GLUE_GRID_NOTES = GLUE_PERIODS.map(periodToGridNote);

/** The grid note a stored byte plays; 0 for a byte that is no note (rest, note-off, marker). */
export function glueMonByteToNote(v: number): number {
  return GLUE_GRID_NOTES[v >> 1] ?? 0;
}

/** The stored byte of a grid note, tie bit clear; null for a note the player's table does not hold. */
export function glueMonNoteToByte(note: number): number | null {
  const i = GLUE_GRID_NOTES.indexOf(note);
  return i < 0 ? null : i << 1;
}

function encodeGlueMonCell(cell: TrackerCell): Uint8Array {
  const note = cell.note ?? 0;
  const instr = cell.instrument ?? 0;
  const noteByte = glueMonNoteToByte(note);

  // Byte-exact carrier restore: reproduce the exact source byte while the cell still shows what that byte decodes to.
  // An edit (the grid copies the cell, carrier included) changes note or instrument, so it is encoded from them below;
  // a note byte keeps its tie/portamento LSB.
  const carrier = cell.period;
  if (carrier !== undefined) {
    const v = carrier & 0xff;
    const shownNote = glueMonByteToNote(v);
    const shownInstr = v >= 0xc8 && v <= 0xcf ? v - 0xc7 : 0;
    if (shownNote === note && shownInstr === instr) return new Uint8Array([v]);
    if (noteByte !== null && shownNote !== 0) return new Uint8Array([noteByte | (v & 1)]);
  }

  // A note outside the player's table never gets here: the layout's storeNote refuses it and the exporter reports it.
  if (noteByte !== null) return new Uint8Array([noteByte]);
  if (note === GRID_NOTE_OFF) return new Uint8Array([GLUE_NOTE_OFF]);

  // Edited command-lane cell (sample-select): instrument 1..8 → marker 0xC8-0xCF.
  if (instr >= 1 && instr <= 8) {
    return new Uint8Array([0xc7 + instr]);
  }

  return new Uint8Array([GLUE_REST]);
}

registerPatternEncoder('glueMon', () => encodeGlueMonCell);

export { encodeGlueMonCell };
