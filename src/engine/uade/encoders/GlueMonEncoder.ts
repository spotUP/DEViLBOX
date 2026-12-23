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
import { audibleShift } from '@/lib/amiga/audibleShift';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { pitchToNoteValue } from '@/lib/tracker/noteValue';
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
/** Every sound of the player, drums included, loops a wave of this many bytes. */
export const GLUE_WAVE_BYTES = 32;
/** Semitones from the name of a period to the pitch heard: one wave is one cycle, so period 428 sounds middle C. */
export const GLUE_NOTE_SHIFT = audibleShift(GLUE_WAVE_BYTES);
const glueNoteOfPeriod = (period: number): number => pitchToNoteValue(periodToPitch(period) + GLUE_NOTE_SHIFT);
/** The grid note of each table entry, named by the pitch it sounds: C-1 up to C-5. */
const GLUE_GRID_NOTES = GLUE_PERIODS.map(glueNoteOfPeriod);

/** The grid note a stored byte plays, 97 for the note-off byte; 0 for a byte that is neither (rest, marker). */
export function glueMonByteToNote(v: number): number {
  return v === GLUE_NOTE_OFF ? GRID_NOTE_OFF : GLUE_GRID_NOTES[v >> 1] ?? 0;
}

/** The stored byte of a grid note, tie bit clear; null for a note the player's table does not hold. */
export function glueMonNoteToByte(note: number): number | null {
  const i = GLUE_GRID_NOTES.indexOf(note);
  return i < 0 ? null : i << 1;
}

function encodeGlueMonCell(cell: TrackerCell): Uint8Array {
  const note = cell.note ?? 0;
  const noteByte = glueMonNoteToByte(note);

  // Byte-exact carrier restore: reproduce the exact source byte while the cell still shows what that byte decodes to.
  // An edit (the grid copies the cell, carrier included) changes the note, so it is encoded from it below; a note byte
  // keeps its tie/portamento LSB. The voice always plays its own wave: a note voice stores no instrument number.
  const carrier = cell.period;
  if (carrier !== undefined) {
    const v = carrier & 0xff;
    const shownNote = glueMonByteToNote(v);
    if (shownNote === note) return new Uint8Array([v]);
    if (noteByte !== null && shownNote !== 0) return new Uint8Array([noteByte | (v & 1)]);
  }

  // A note outside the player's table never gets here: the layout's storeNote refuses it and the exporter reports it.
  if (noteByte !== null) return new Uint8Array([noteByte]);
  if (note === GRID_NOTE_OFF) return new Uint8Array([GLUE_NOTE_OFF]);

  return new Uint8Array([GLUE_REST]);
}

/**
 * Voice 4 of a percussion song (voice 4 envelope bytes 2-3 are "RM"): bytes 0xC8-0xCF are drum commands, not notes.
 * Each command loads its own period and slide step (player code 0x3cc-0x4d8; k_commands in gluemon.c), and the slide
 * runs once before the first write, so AUD3PER starts at period - step and moves on every tick. The grid names that
 * first written period; every command is an instrument of its own, so two commands that start on the same note stay apart.
 */
export const GLUE_DRUMS: readonly { wave: string; period: number; step: number; volume: number; decrement: number }[] = [
  { wave: 'Ramp', period: 0x710, step: -255, volume: 0x40, decrement: 8 },
  { wave: 'Noise, new every tick', period: 0x710, step: 20, volume: 0x40, decrement: 4 },
  { wave: 'Wave 4 of the song', period: 0x1c4, step: -50, volume: 0x40, decrement: 4 },
  { wave: 'Wave 4 of the song', period: 0x25c, step: -50, volume: 0x40, decrement: 4 },
  { wave: 'Wave 4 of the song', period: 0x388, step: -50, volume: 0x40, decrement: 4 },
  { wave: 'Wave 4 of the song', period: 0x4b8, step: -50, volume: 0x40, decrement: 4 },
  { wave: 'Noise, new every tick', period: 0x25c, step: -10, volume: 0x30, decrement: 16 },
  { wave: 'Noise, new every tick', period: 0x25c, step: -10, volume: 0x28, decrement: 2 },
];
/** In a percussion song voices 1-3 are instruments 1-3 and the drum commands follow. */
export const GLUE_FIRST_DRUM_INSTRUMENT = 4;
const GLUE_DRUM_NOTES = GLUE_DRUMS.map((d) => glueNoteOfPeriod(d.period - d.step));
const GLUE_DRUM_FIRST = 0xc8;

/** The drum command (0..7) whose sound starts on a grid note, `prefer` if it is one of them; -1 when none does. */
export function glueMonDrumOfNote(note: number, prefer = -1): number {
  return GLUE_DRUM_NOTES[prefer] === note ? prefer : GLUE_DRUM_NOTES.indexOf(note);
}

/** What the drum lane shows for a stored byte. Any other byte is neither note nor command there and shows empty. */
export function glueMonDrumShown(v: number): { note: number; instrument: number } {
  const note = GLUE_DRUM_NOTES[v - GLUE_DRUM_FIRST];
  return note === undefined ? { note: 0, instrument: 0 } : { note, instrument: v - GLUE_DRUM_FIRST + GLUE_FIRST_DRUM_INSTRUMENT };
}

/** Encode a drum-lane cell. It never writes a note byte or 0xFE: the player would play pattern bytes as a waveform. */
export function encodeGlueMonDrumCell(cell: TrackerCell): Uint8Array {
  const note = cell.note ?? 0;
  const instr = cell.instrument ?? 0;
  const command = instr - GLUE_FIRST_DRUM_INSTRUMENT;
  const carrier = (cell.period ?? GLUE_REST) & 0xff;
  const shown = glueMonDrumShown(carrier);
  if (shown.note === note && shown.instrument === instr) return new Uint8Array([carrier]);
  // A new instrument number alone selects that command; a new note selects the command that starts on it.
  const byInstrument = command in GLUE_DRUMS && instr !== shown.instrument && (note === 0 || note === shown.note);
  const drum = byInstrument ? command : glueMonDrumOfNote(note, command);
  return new Uint8Array([drum < 0 ? GLUE_REST : GLUE_DRUM_FIRST + drum]);
}

/**
 * Why the one byte of a cell cannot hold `cell`, or null. `was`: the cell the stored byte shows. The voice decides the sound
 * (gluemon.c start_note): voices 1 to 4 always play their own wave, and the drum lane one command per instrument number.
 */
export function glueMonCellRefusal(cell: TrackerCell, was: TrackerCell, voice: number, drumLane: boolean): string | null {
  const { note, instrument } = cell;
  if (cell.volume || cell.effTyp || cell.eff || cell.effTyp2 || cell.eff2) return 'this format has notes only: no volume and no effects';
  if (note === was.note && instrument === was.instrument) return null;
  if (drumLane) {
    if (note === GRID_NOTE_OFF) return 'The drum voice has no note off'; // the player would play pattern bytes as a waveform
    const shown = glueMonDrumShown(encodeGlueMonDrumCell({ ...cell, period: was.period })[0]);
    if (note && note !== was.note && note !== shown.note) return 'no drum of this format starts on this note';
    if (instrument && instrument !== shown.instrument) return note && note !== was.note
      ? `this note is drum instrument ${shown.instrument}`
      : `the drum voice has the instruments ${GLUE_FIRST_DRUM_INSTRUMENT} to ${GLUE_FIRST_DRUM_INSTRUMENT + GLUE_DRUMS.length - 1}`;
    return null;
  }
  if (note === GRID_NOTE_OFF) return null;
  if (note && glueMonNoteToByte(note) === null) return 'this format plays the notes from C-1 up to C-5';
  if (instrument && !note) return 'an instrument needs a note on the same row';
  return instrument && instrument !== voice + 1 ? `voice ${voice + 1} always plays instrument ${voice + 1}` : null;
}

registerPatternEncoder('glueMon', () => encodeGlueMonCell);

export { encodeGlueMonCell };
