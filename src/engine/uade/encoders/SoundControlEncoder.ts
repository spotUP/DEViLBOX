/**
 * SoundControlEncoder — Encodes TrackerCell back to Sound Control native format.
 *
 * Sound Control tracks use variable-length events:
 *   Note event:  4 bytes { noteByte, duration, sampleNumber, volume }
 *   Wait event:  2 bytes { 0x00, numTicks }
 *   End marker:  2 bytes { 0xFF, 0xFF }
 *
 * Only note cells (4 bytes) can be edited in-place without changing track length.
 * Wait/empty cells cannot be converted to notes (would change byte count).
 *
 * Note encoding:
 *   SC 3.x: hi-nibble = octave (0-7), lo-nibble = semitone (0-11; 12 plays the next C); the byte indexes the period table
 *   SC 4.0+: the same nibbles, 12 semitones to the octave and an octave of 12 entries
 *
 * The parser records each note event's file offset during parsing, enabling
 * getCellFileOffset to return the correct address for chip RAM patching.
 */

import type { TrackerCell } from '@/types';
import { registerPatternEncoder } from '../UADEPatternEncoder';
import { periodToGridNote, periodToNote } from '@/lib/amiga/periodNotes';
import { NOTE_LOWEST } from '@/lib/tracker/noteValue';

/**
 * Byte-exact carrier restore. SoundControlParser.decodeCell stashes the exact 4 source
 * bytes of a note event in the invisible period/pan/cutoff carriers (fields the parser's
 * grid loop never sets); reproduce all 4 bytes verbatim for an unedited cell so the note
 * round-trips (the parser drops the unused byte and masks the volume top bit, and the note
 * maps through a nearest-match table — none of which the derivation inverts exactly).
 * Edited grid cells lack the carriers and keep the derived encoding.
 */
function applySoundControlCarriers(out: Uint8Array, cell: TrackerCell): void {
  if (cell.period !== undefined && cell.pan !== undefined && cell.cutoff !== undefined) {
    out[0] = (cell.period >> 8) & 0xFF;
    out[1] = cell.period & 0xFF;
    out[2] = cell.pan & 0xFF;
    out[3] = cell.cutoff & 0xFF;
  }
}

/** Duration of a note typed on a blank row (8 is the most common duration of the corpus song). */
const DEFAULT_DURATION = 8;

/** Grid instrument id -> sample table index: the parser gives sample s the instrument id s + 1. */
function scSampleNumber(instrument: number | undefined): number {
  return instrument && instrument > 0 ? (instrument - 1) & 0xFF : 0;
}

/**
 * Sound Control 4.0/5.0 note byte <-> grid note, measured from the replayer (NostalgicPlayer
 * SoundControl40_50Player.cs): the byte is octave<<4 | semitone, the voice plays
 * periods[semitone + octave * 12], and periods[] is BasePeriod[0..11] >> (2..9) per octave, 96 entries
 * (indices 96-127 are 0: silent). The grid note is periodToNote of that period (856 = C-1). Indices below 36
 * lie under C-0 and show as C-0; their bytes ride in the byte carriers.
 */
const SC40_BASE_PERIOD = [0xd600, 0xca00, 0xbe80, 0xb400, 0xa980, 0xa000, 0x9700, 0x8e80, 0x8680, 0x7f00, 0x7800, 0x7100];

function sc40NoteToXm(noteByte: number): number {
  if (noteByte === 0) return 0;
  const n = (noteByte & 0x0f) + (noteByte >> 4) * 12;
  if (n >= 96) return 0;
  return periodToNote(SC40_BASE_PERIOD[n % 12] >> (2 + Math.floor(n / 12)));
}

/** Grid note -> SC 4.0+ note byte; 0 for a note the format cannot play (above B-4, note 60). */
function xmToSc40Note(xmNote: number): number {
  if (xmNote <= 0) return 0;
  for (let n = 95; n >= 0; n--) {
    const b = ((n / 12) << 4) | (n % 12);
    if (sc40NoteToXm(b) === xmNote) return b;
  }
  return 0;
}

/** Slot 12 of an octave, which only 3.x reaches: the C above. Slots 13-15 hold period 0. */
const SC3X_SLOT_12_PERIOD = 0x6b00;

/**
 * Sound Control 3.x note byte -> grid note. The replayer (soundcontrol-wasm/src/soundcontrol.c, sc_build_periods and
 * sc_play_track) uses the byte itself as the index into 8 octaves of 16 periods, base[slot] >> (2 + octave), and is
 * silent from 0x80 up: 0x50 plays 428 = C-2. A period under c_1 has no name in the grid and shows as c_1.
 */
function sc3xNoteToXm(noteByte: number): number {
  const slot = noteByte & 0x0f;
  if (noteByte === 0 || noteByte >= 0x80 || slot > 12) return 0;
  const base = slot === 12 ? SC3X_SLOT_12_PERIOD : SC40_BASE_PERIOD[slot];
  return periodToGridNote(base >> (2 + (noteByte >> 4))) || NOTE_LOWEST;
}

/** Grid note -> SC 3.x note byte; 0 for a note the format cannot play (above B-4, note 60). */
function xmToSc3xNote(xmNote: number): number {
  if (xmNote === 0) return 0;
  for (let n = 95; n >= 24; n--) {
    const b = (Math.floor(n / 12) << 4) | (n % 12);
    if (sc3xNoteToXm(b) === xmNote) return b;
  }
  return 0;
}

function encodeCellWith(toByte: (note: number) => number, toNote: (noteByte: number) => number, cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const out = new Uint8Array(4);
  const note = cell.note ?? 0;
  // Several bytes can share a grid name (3.x slot 12, periods under the lowest name): an unchanged note keeps its byte.
  out[0] = stored && toNote(stored[0]) === note ? stored[0] : toByte(note);
  out[1] = stored?.[1] ?? DEFAULT_DURATION; // duration is not in the grid: an edit of an existing event keeps its stored byte, a new note gets the default
  out[2] = scSampleNumber(cell.instrument);
  out[3] = (cell.volume ?? 0) & 0x7F;
  applySoundControlCarriers(out, cell);
  return out;
}

/** Encode a TrackerCell to SC 4.0+ format (4 bytes). */
function encodeSoundControl40Cell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  return encodeCellWith(xmToSc40Note, sc40NoteToXm, cell, stored);
}

/** Encode a TrackerCell to SC 3.x format (4 bytes). */
function encodeSoundControl3xCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  return encodeCellWith(xmToSc3xNote, sc3xNoteToXm, cell, stored);
}

// Register the 4.0+ encoder as default (most common)
registerPatternEncoder('soundControl', () => encodeSoundControl40Cell);

export { encodeSoundControl40Cell, encodeSoundControl3xCell, xmToSc40Note, sc40NoteToXm, xmToSc3xNote, sc3xNoteToXm };
