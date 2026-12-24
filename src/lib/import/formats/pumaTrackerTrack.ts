/**
 * PumaTracker track entries and notes: the one mapping the parser, the exporter and the chip-RAM encoder share.
 *
 * A track is a list of 4-byte entries {noteX2, instrEffect, param, duration}. The player (pumatracker.c read_track_entry)
 * reads one entry at the entry's first row and holds it for `duration` rows: the rows after the first belong to the entry
 * and hold nothing of their own (pumatracker.c puma_pattern_cell; OpenMPT Load_puma.cpp stores pattern[row] at the entry
 * row only). The grid shows an entry on its first row and leaves the rest of its rows empty.
 *
 * noteX2 is a byte offset into the player's period word table (pumatracker.c k_periods, note_period), so the note it types
 * is the period PUMA_PERIODS[noteX2 / 2], named like every Amiga period cell. A built-in wave is 32 bytes long, so it
 * sounds two octaves above that name: the grid shows the heard note (`waveShift`, pumaWaveShift). Samples keep the name.
 */

import { audibleShift } from '@/lib/amiga/audibleShift';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';

/** pumatracker.c k_periods: index = noteX2 / 2. */
export const PUMA_PERIODS: readonly number[] = [
  0,    6848, 6464, 6096, 5760, 5424, 5120, 4832, 4560, 4304, 4064, 3840, 3624, 3424, 3232, 3048, 2880, 2712, 2560,
  2416, 2280, 2152, 2032, 1920, 1812, 1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960,  906,  856,
  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  453,  428,  404,  381,  360,  339,  320,  302,  285,
  269,  254,  240,  226,  214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
];

/** Semitones the first waveform of an instrument sounds above its period's name: slots 0-9 are samples, 10-51 the looped 32-byte waves. */
export function pumaWaveShift(waveform: number): number {
  return waveform >= 10 && waveform < 52 ? audibleShift(32) : 0;
}

/** The grid note a stored note byte types (0 for no note, or for a period the grid cannot name). */
export function pumaNoteToGrid(noteX2: number, waveShift = 0): number {
  if (!noteX2 || noteX2 & 1) return 0;
  const period = PUMA_PERIODS[noteX2 >> 1];
  return period ? pitchToNoteValue(periodToPitch(period) + waveShift) : 0;
}

/** The note byte that plays a grid note (0 for no note); null when the player's table has no period for it. */
export function pumaGridToNote(note: number, waveShift = 0): number | null {
  if (!note) return 0;
  const pitch = noteValueToPitch(note);
  if (pitch === null) return null;
  for (let i = 1; i < PUMA_PERIODS.length; i++) {
    if (periodToPitch(PUMA_PERIODS[i]) + waveShift === pitch) return i * 2;
  }
  return null;
}

export interface PumaRow { noteX2: number; instrEffect: number; param: number }

export function pumaRowIsEmpty(r: PumaRow): boolean {
  return !r.noteX2 && !r.instrEffect && !r.param;
}

/**
 * The entries of one track's rows: each non-empty row starts an entry that lasts until the next non-empty row; empty rows
 * at the top form one empty entry. The inverse of the parser's reading, so a grid read from a file writes the same
 * entries back unless the file split a run with an explicit empty entry (the grid cannot show that split).
 */
export function pumaEncodeTrack(rows: readonly PumaRow[]): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < rows.length) {
    const r = rows[i];
    let len = 1;
    while (i + len < rows.length && len < 255 && pumaRowIsEmpty(rows[i + len])) len++;
    out.push(r.noteX2, r.instrEffect, r.param, len);
    i += len;
  }
  return Uint8Array.from(out);
}
