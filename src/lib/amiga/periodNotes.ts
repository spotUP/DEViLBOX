/**
 * Amiga period <-> tracker note, in ProTracker naming - the one naming every
 * Amiga-period cell in DEViLBOX uses (owner decision 2026-09-29).
 *
 *   period 856 = note 13 = C-1
 *   period 428 = note 25 = C-2
 *   period 214 = note 37 = C-3   (ProTracker's range is C-1..B-3, notes 13-48)
 *
 * The table extends an octave below and two above ProTracker's for the
 * formats that use them (1712 = note 1 = C-0 ... 28 = note 72 = B-5).
 *
 * Before this module the conversion was written out in some forty files
 * under five namings (this one, FT2's +24, an index -12, and two more), so
 * a MOD loaded one way exported two octaves off and grids written back
 * through the shared MOD encoder landed in the wrong octave. Every importer,
 * encoder, exporter and the replayer's fallback go through these two
 * functions.
 */
import { getPeriodExtended } from '@/engine/effects/PeriodTables';
import { pitchToNoteValue } from '@/lib/tracker/noteValue';

/** Finetune-0 periods, index 0 = note 1 (C-0). */
export const AMIGA_PERIODS: readonly number[] = [
  1712, 1616, 1525, 1440, 1357, 1281, 1209, 1141, 1077, 1017, 961, 907,  // C-0 (extended)
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453,            // C-1
  428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226,            // C-2
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,            // C-3
  107, 101, 95, 90, 85, 80, 75, 71, 67, 63, 60, 56,                      // C-4 (extended)
  53, 50, 47, 45, 42, 40, 37, 35, 33, 31, 30, 28,                        // C-5 (extended)
];

/** Note 13 (C-1) - the first note of ProTracker's own three octaves. */
export const PT_FIRST_NOTE = 13;
/** Note 48 (B-3) - the last. */
export const PT_LAST_NOTE = 48;

/** The note a period plays (nearest table entry); 0 for no period. */
export function periodToNote(period: number): number {
  if (!(period > 0)) return 0;
  let best = 0, bestDiff = Infinity;
  for (let i = 0; i < AMIGA_PERIODS.length; i++) {
    const diff = Math.abs(AMIGA_PERIODS[i] - period);
    if (diff < bestDiff) { bestDiff = diff; best = i + 1; }
  }
  return best;
}

/**
 * The pitch a period plays, in the same naming as periodToNote (856 = 13 =
 * C-1) but not bounded by the table: a period beyond C-0..B-5 is read an
 * octave at a time, so it can return 0 or less (Digital Mugician's lowest
 * period, 3220, is note -10) or more than 72. For measuring pitch and
 * intervals; a grid cell still needs periodToNote's 1..72. 0 for no period
 * is not distinguishable here - callers test `period > 0` first.
 */
export function periodToPitch(period: number): number {
  let p = period, octaves = 0;
  const lowest = AMIGA_PERIODS[0], highest = AMIGA_PERIODS[AMIGA_PERIODS.length - 1];
  while (p > lowest * 1.03) { p /= 2; octaves--; }
  while (p < highest * 0.97) { p *= 2; octaves++; }
  return periodToNote(p) + 12 * octaves;
}

/**
 * The grid note (stored value, noteValue.ts) a period plays: periodToNote inside C-0..B-5, the octave below C-0
 * as negative values (c_1..b_1) for periods up to twice C-0's, 0 (no note) for a period the grid cannot name.
 * Shared by the Future Player and Voodoo Supreme grids.
 */
export function periodToGridNote(period: number): number {
  if (!(period > 0)) return 0;
  return pitchToNoteValue(periodToPitch(period));
}

/**
 * The note a period plays, read within ProTracker's own three octaves
 * (C-1..B-3, notes 13-48): the nearest of those, however far outside the
 * period lies. The classic ProTracker-family reading; 0 for no period.
 */
export function periodToPtNote(period: number): number {
  if (!(period > 0)) return 0;
  let best = PT_FIRST_NOTE, bestDiff = Infinity;
  for (let n = PT_FIRST_NOTE; n <= PT_LAST_NOTE; n++) {
    const diff = Math.abs(AMIGA_PERIODS[n - 1] - period);
    if (diff < bestDiff) { bestDiff = diff; best = n; }
  }
  return best;
}

/**
 * The period for a note (1 = C-0 ... 72 = B-5); 0 for no note or out of
 * range. A finetune (-8..7) takes ProTracker's finetuned table.
 */
export function noteToPeriod(note: number, finetune = 0): number {
  const n = Math.round(note);
  if (n < 1 || n > AMIGA_PERIODS.length) return 0;
  // PeriodTables numbers notes from its own origin: its 48 is period 428.
  if (finetune) return getPeriodExtended(n + 23, finetune);
  return AMIGA_PERIODS[n - 1];
}

/**
 * The period a cell plays: its own stored period while that still names the
 * cell's note (a finetuned or off-table period - Cinter's, SoundFX's - kept
 * byte-exact), else its note's period. An edit that moves the note (typing,
 * transposing, pasting a note without its period) leaves the old period
 * naming another note, so it stops counting - wherever it is read, with no
 * edit path having to remember to clear it. 0 for no note.
 */
export function cellPeriod(cell: { note?: number; period?: number } | undefined, finetune = 0): number {
  if (!cell || !cell.note || cell.note < 1 || cell.note > 96) return 0;
  // Readers clamp to ProTracker's three octaves or read the whole table; either naming counts.
  if (cell.period && cell.period > 0 && (periodToNote(cell.period) === cell.note || periodToPtNote(cell.period) === cell.note)) return cell.period;
  return noteToPeriod(cell.note, finetune);
}

/**
 * The song formats whose cells do NOT carry Amiga periods: note numbers
 * (XM, IT, S3M, AdPlug, Hively's AHX / HVL, Furnace, XRNS) or the register
 * data of a chip / game-music player (the sound is made by the tune's own
 * program, the grid only shows it). Every other format string is an Amiga
 * tracker or player - MOD and its ~100 parsers, OKT, MED, FC, JamCracker,
 * MusicLine, UADE ... - whose cells are periods.
 *
 * The set is read off the format registry (FormatRegistry.ts): every
 * chip-dump and c64-chip entry's parser names its format here, plus the PC
 * and note-number trackers; typingOctaveFollowsTheSong.test.ts counts the
 * registry again and fails when a parser of those families names a format
 * this table lacks.
 */
export const NOTE_NUMBER_FORMATS: ReadonlySet<string> = new Set([
  // PC / note-number trackers
  'XM', 'IT', 'S3M', 'DBM', 'AdPlug', 'AHX', 'HVL', 'KT', 'FUR', 'DMF', 'XRNS', 'Organya', 'PxTone',
  // C64
  'SID',
  // chip and game-music players (registry families chip-dump, c64-chip)
  'VGM', 'S98', 'YM', 'NSF', 'SAP', 'ASAP', 'GBS', 'AY', 'KSS', 'HES', 'SPC', 'GYM', 'SNDH', 'ZXTune',
  'MDX', 'PMD', 'FMP', 'PiyoPiyo', 'TFM',
  // PC speaker: cell note = BASIC PLAY semitone + 1 (O4 C = note 49 = 261.6 Hz, C-4 as in XM)
  'AnsiMusic',
  // own WASM players whose cells hold MIDI-style note numbers (PieceParser, AxsParser)
  'PIECE', 'AXS',
]);

/**
 * Whether a song's cells play by Amiga periods: everything but the
 * NOTE_NUMBER_FORMATS. The one rule behind TrackerReplayer's period mode,
 * ToneEngine.amigaPeriodSong (K4) and the editor's typing octave (K12).
 */
export function songUsesAmigaPeriods(format: string): boolean {
  return !NOTE_NUMBER_FORMATS.has(format);
}

/**
 * The octave the lower key row (Z..M) types at, so the keyboard maps as in
 * ProTracker: pt2-clone's keyOctave is zero-initialised = OCTAVE_HIGH
 * (pt2_header.h:162), where Z is scancode2NoteHi 12 = C-2 = period 428
 * (pt2_edit.c:42) and Q is 24 = C-3; F1 (OCTAVE_LOW) would put Z at C-1.
 */
export const PROTRACKER_TYPING_OCTAVE = 2;
/** The editor's typing octave for every other format. */
export const DEFAULT_TYPING_OCTAVE = 4;

/**
 * HivelyTracker's default basekey is 24 (gui.c:80) and a piano key writes
 * note i + basekey + 1 (gui.c:7859, note 1 = the lowest C, named C-1), so Z
 * types C-3: typing octave 3. F1-F5 set basekey (F-1)*12 = octaves 1-5.
 */
export const HIVELY_TYPING_OCTAVE = 3;

/**
 * AHX / HVL grid notes carry HivelyTracker's names, not the period's: its table
 * (gui.c notenames[]) names note 1 C-1 and note 60 B-5. Owner decision
 * 2026-12-19, the written exception in docs/FORMAT_TYPED_NOTE_GRID.md. The
 * native step keeps the file's byte; only the grid cell is this much higher.
 */
export const HIVELY_CELL_NOTE_OFFSET = 12;
const HIVELY_NOTE_MAX = 60;

/** Grid cell note of a native AHX/HVL note byte; 0 for an empty or unnamed (61+) byte. */
export function hivelyNoteToCell(note: number): number {
  return note > 0 && note <= HIVELY_NOTE_MAX ? note + HIVELY_CELL_NOTE_OFFSET : 0;
}

/** Native AHX/HVL note byte of a grid cell note; null when the format cannot hold it. */
export function hivelyNoteFromCell(cellNote: number): number | null {
  if (cellNote === 0) return 0;
  const note = cellNote - HIVELY_CELL_NOTE_OFFSET;
  return note >= 1 && note <= HIVELY_NOTE_MAX ? note : null;
}
const HIVELY_FORMATS: ReadonlySet<string> = new Set(['AHX', 'HVL']);

/** The typing octave a song of this format starts with. */
export function typingOctaveFor(format: string): number {
  if (HIVELY_FORMATS.has(format)) return HIVELY_TYPING_OCTAVE;
  return songUsesAmigaPeriods(format) ? PROTRACKER_TYPING_OCTAVE : DEFAULT_TYPING_OCTAVE;
}
