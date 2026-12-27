/**
 * UADEPatternEncoder — Generic interface for encoding pattern cells back to
 * native binary format, enabling live pattern editing via chip RAM patching.
 *
 * Each format provides an encoder that reverses its parser's cell decoding.
 * The encoder is registered by format name and attached to TrackerSong as
 * `uadePatternLayout` so the pattern editor can write edits back to chip RAM.
 *
 * Architecture:
 *   User edits cell → encodeCell(cell) → binary bytes
 *   → compute chip RAM address: moduleBase + patternDataFileOffset + cellOffset
 *   → UADEChipEditor.writeBytes(addr, bytes)
 *   → 68k replayer reads modified data on next tick
 *   → exportModule() captures all edits automatically
 */

import type { TrackerCell } from '@/types';
import { periodToNote as amigaPeriodToNote } from '@/lib/amiga/periodNotes';
import { isLowOctaveNote } from '@/lib/tracker/noteValue';

// ─── Pattern Layout Descriptor ────────────────────────────────────────────────

/** The row a player is on, and how many ticks it lasts. */
export interface PlayingRow { songPos: number; row: number; ticks: number }

export interface UADEPatternLayout {
  /** Format identifier (e.g., 'chuckBiscuits', 'soundfx', 'dsm') */
  formatId: string;

  /** File byte offset where pattern data section begins */
  patternDataFileOffset: number;

  /** Bytes per pattern cell (e.g., 5 for ChuckBiscuits, 4 for SoundFX) */
  bytesPerCell: number;

  /** Rows per pattern (usually 64) */
  rowsPerPattern: number;

  /** Number of channels in the module */
  numChannels: number;

  /** Total number of patterns */
  numPatterns: number;

  /** Size of module binary in bytes (for export) */
  moduleSize: number;

  /**
   * Encode a TrackerCell back to native binary bytes.
   * Returns a Uint8Array of exactly `bytesPerCell` length.
   * `stored` is the cell's current bytes, passed when `encodeOverStored` is
   * set, so bytes the grid has no field for are kept rather than invented.
   * `channel` is the grid column the cell sits in, passed by writers that know it,
   * for formats whose command names the voice it plays on (TFMX).
   * `pattern` / `row` are the cell's song position, passed by writers that know it, for formats whose grid shows a
   * value carried in from an earlier row (669's sticky command 6).
   */
  encodeCell: (cell: TrackerCell, stored?: Uint8Array, channel?: number, pattern?: number, row?: number) => Uint8Array;

  /**
   * The cell holds bytes the grid does not show (Ron Klaren's wait byte, the
   * row's duration): writers read the stored bytes and hand them to
   * encodeCell, which keeps them.
   */
  encodeOverStored?: true;

  /**
   * Decode native binary bytes back to a TrackerCell.
   * Inverse of encodeCell. Used by the chip RAM pattern reader to populate
   * pattern display after UADE loads a packed/compiled module.
   * If not provided, the format's parser is responsible for populating patterns.
   * `fileOffset` is the cell's absolute file offset (getCellFileOffset), for
   * formats whose decoding depends on stream context at that position.
   */
  decodeCell?: (bytes: Uint8Array, fileOffset?: number) => TrackerCell;

  /**
   * Optional custom offset calculation for formats with non-standard layouts
   * (e.g., track indirection, IFF chunks with per-pattern offsets).
   * If provided, overrides the default row-major offset calculation.
   * Returns the file byte offset for the given cell.
   */
  getCellFileOffset?: (pattern: number, row: number, channel: number) => number;

  /**
   * Set by a format whose grid expands one stored pattern into several grid patterns (song positions): two grid cells
   * with the same getCellFileOffset are one stored cell, so an edit of one is carried to the others in the same undo step
   * (sharedCellEdits.ts).
   */
  propagateSharedCells?: boolean;

  /**
   * With propagateSharedCells: the other cells an edit changes, for a format whose stored row plays at other ROW numbers too
   * (Jesper Olsen), or whose cell shows bytes of two places. Answers instead of the same-row search.
   */
  sharedCells?: (
    pattern: number, row: number, channel: number, before: TrackerCell, after: TrackerCell,
    patterns: ReadonlyArray<{ channels: ReadonlyArray<{ rows: ReadonlyArray<TrackerCell> }> }>,
  ) => Array<{ pattern: number; row: number; channel: number; values: Partial<TrackerCell> }>;

  /** With propagateSharedCells: cell fields a grid position owns itself (not stored in the shared cell), never carried to the others. */
  positionBoundFields?: (row: number, channel: number) => ReadonlyArray<keyof TrackerCell>;

  /**
   * With propagateSharedCells: the stored cell a grid cell is, for a format where a row can be shared but hold no bytes yet
   * (getCellFileOffset -1: an empty StoneTracker row inside a track played at several positions). Grid cells with one key are
   * one stored cell. Undefined: the file offset is the key.
   */
  sharedCellKey?: (pattern: number, row: number, channel: number) => string;

  /**
   * A format that plays one stored track at several positions with a per-position transpose (Future Composer sequence
   * transpose, Delta Music track-list transpose): grid note = stored note + noteOffset, in semitones, where the stored
   * note is the note decodeCell / encodeCell work in. null: the grid note of this cell is not its stored note plus an
   * offset (an absolute pitch from an instrument macro), so a grid note edit has no stored note to land in.
   * Undefined field: offset 0 everywhere. Read through encodeStoredCell and sharedCellEdits.
   * `instrument`: the cell's instrument number, for an offset that follows the instrument's wave length (AProSys);
   * undefined: the one the file has there.
   */
  noteOffset?: (pattern: number, row: number, channel: number, instrument?: number) => number | null;

  /**
   * A format whose grid shows the TYPED note while the player adds a per-position transpose at play time (SidMon 1
   * track transpose, Future Composer sequence transpose): that transpose for this cell, in the format's own note-index
   * steps. The grid never applies it; read it to know the pitch a cell sounds at.
   */
  /** Grids laid on a shared time line: the per-channel position-list entry a cell plays from (Ron Klaren's replayer setCell takes it). */
  sourcePosition?: (pattern: number, row: number, channel: number) => number;
  playTranspose?: (pattern: number, row: number, channel: number) => number;
  /** The one effect id of a format whose effect is a plain byte (HSC-Tracker): typing in the effect column writes this id. */
  onlyEffect?: number;
  /** The instrument is changed on a row of its own (HSC-Tracker), so a typed note is stored without an instrument number. */
  instrumentRows?: true;
  /** The transpose the player adds to the STORED note, also where the cell already shows the note heard and playTranspose is 0 (Ron Klaren samples). */
  entryTranspose?: (pattern: number, row: number, channel: number) => number;

  /** Instrument numbers the player adds to the typed grid instrument at (pattern,row,channel) (InStereo! 1.0 position sound transpose). */
  playInstrumentTranspose?: (pattern: number, row: number, channel: number) => number;

  /**
   * Player ticks each row lasts, per song position, for a player whose rows have lengths of their own (AProSys: step
   * duration times the order list's speed). Set, the grid follow counts these instead of initialSpeed per row.
   */
  rowTicks?: readonly (readonly number[])[];

  /**
   * rowTicks of an edited copy of the module. `playing` is the row the player is on: what it read when that row and its
   * step began (the row length, the voices' track positions) stays, everything after follows `bytes`.
   */
  rowTicksOf?: (bytes: Uint8Array, playing?: PlayingRow) => number[][];

  /**
   * The general form of noteOffset, for a format whose stored note is not the grid note minus a semitone offset
   * (Delta Music 1: the track transpose moves a period-table index, and stored indices below C-0 have no note name).
   * storeNote: the cell fields that make encodeCell store the grid note at this cell, null when the note cannot be
   * stored there. playedNote: the grid note stored fields (from storeNote) play at a cell, null when none.
   * Set both or neither; they take precedence over noteOffset. Read through storedNoteFields / playedNoteOf.
   * `instrument`: as for noteOffset.
   */
  storeNote?: (pattern: number, row: number, channel: number, gridNote: number, instrument?: number) => Partial<TrackerCell> | null;
  playedNote?: (pattern: number, row: number, channel: number, stored: Partial<TrackerCell>, instrument?: number) => number | null;

  /**
   * A cell whose bytes depend on where it sits - a step's transposes, a row
   * of a packed stream whose later rows move when its length changes - is
   * written by the layout itself: the byte runs to write, at offsets from the
   * module start ([] when nothing changes or the cell cannot be written).
   * When set it replaces encodeCell for live writes, and the grid is not a
   * per-cell byte view of chip RAM, so there is no chip-RAM read-back.
   */
  /**
   * A format whose grid shows stream command arguments as effects (cellEffectSlots): the byte patches (offset, value)
   * that put the cell's edited effects into the module, and whether the cell's note is as parsed (then the writers
   * leave the note bytes alone instead of re-deriving them from the grid note). Applied by patchModuleByLayout
   * and the chip-RAM cell writer next to encodeCell.
   */
  /** A note on a row the layout has no byte for, put in by growing the module: the new module bytes, or null when the row takes no note. */
  insertNote?: (bytes: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell) => Uint8Array | null;
  /** `refusal`: why part of the edit has no byte to write (it would change the stream length); the store shows it and keeps the old cell. */
  /** Byte runs a cell owns away from its `getCellFileOffset` word (TFMX: commands of a second track stacked on the
   *  same voice and tick). Written after the `encodeCell` bytes by every writer of the cell. */
  extraCellRuns?: (pattern: number, row: number, channel: number, cell: TrackerCell) => Array<{ offset: number; bytes: Uint8Array }>;
  effectPatches?: (pattern: number, row: number, channel: number, cell: TrackerCell) => { patches: Array<[number, number]>; noteUnchanged: boolean; refusal?: string | null };
  writeCell?: (pattern: number, row: number, channel: number, cell: TrackerCell) => Array<{ offset: number; bytes: Uint8Array }>;
  /**
   * A cell no stored row covers (a command-stream or timed-row format: the cell lies inside a row that lasts
   * several grid rows). Takes the module as it is now; returns the WHOLE module with the cell's note put in by growing the module (G5), or the
   * reason it cannot. The module grows, so later offsets of this layout are stale: the caller parses the result again.
   */
  growCell?: (module: Uint8Array, pattern: number, row: number, channel: number, cell: TrackerCell) => Uint8Array | string;
  /** The command that holds a track over `tick` of a grid pattern: its file offset, the tick it starts on, the ticks it holds
   *  (0: it ends the step there) and the commands its track reads on `tick`. Undefined when no track runs there (TFMX). */
  commandCovering?: (pattern: number, tick: number, channel: number) => { offset: number; tick: number; ticks: number; commandsOnTick: number } | undefined;
  /**
   * The layout of a module growCell or insertNote returned (the format's parser run again); live edits use it to find
   * their cells in the module chip RAM holds (UADEChipEditor.layoutInRam). Set beside growCell: patchModuleByLayout grows the module
   * itself (every writer, next play and Export alike); unset: the format's own exporter calls growCell.
   */
  relayout?: (module: Uint8Array) => UADEPatternLayout | undefined;
}

/** The cell fields a grid edit changes, grouped as the bytes hold them: a command means nothing without its parameter. */
const EDITED_FIELDS = [['note'], ['instrument'], ['volume'], ['effTyp', 'eff'], ['effTyp2', 'eff2']] as const;

/**
 * encodeCell over the cell's loaded bytes: only the bytes the edit changes are written, the others keep what the module holds
 * (an effect the grid has no name for, a duration, a digit the grid does not show). A byte is changed by the edit when the
 * encoder gives another value for the cell than for the same cell with the fields decodeCell reads from `stored`.
 * A layout with encodeOverStored does this itself. A cell emptied by hand is written empty.
 */
export function encodeOverLoaded(layout: UADEPatternLayout, cell: TrackerCell, stored: Uint8Array | undefined, channel?: number, pattern?: number, row?: number): Uint8Array {
  const bytes = layout.encodeCell(cell, layout.encodeOverStored ? stored : undefined, channel, pattern, row);
  if (layout.encodeOverStored || !stored || !layout.decodeCell || stored.length !== bytes.length) return bytes;
  if (EDITED_FIELDS.every((group) => group.every((f) => !cell[f]))) return bytes;
  const decode = layout.decodeCell;
  const { note, instrument, volume, effTyp, eff, effTyp2, eff2, period } = decode(stored);
  const loaded: TrackerCell = { ...cell, note, instrument, volume, effTyp, eff, effTyp2, eff2 };
  if (cell.period !== undefined) loaded.period = period;
  const unedited = layout.encodeCell(loaded, undefined, channel, pattern, row);
  const merged = bytes.map((b, i) => (b === unedited[i] ? stored[i] : b));
  // One value can span two bytes (a period, a command and its parameter): half an edited value beside half a loaded one is neither.
  const [want, before, got] = [decode(bytes), decode(unedited), decode(merged)];
  const torn = EDITED_FIELDS.some((group) => group.some((f) => want[f] !== before[f]) && group.some((f) => want[f] !== got[f]));
  return torn ? bytes : merged;
}

/**
 * The bytes a grid cell stores at its place in the module: encodeCell of the cell with its grid note taken back through
 * the layout's noteOffset. Null when the note cannot be stored there: the cell's grid note is not an offset stored note,
 * or the stored note falls outside what the format encodes (checked by decoding the result when the layout can decode).
 * The one encoder every writer of a cell's module bytes uses (patchModuleByLayout, the track-index live route).
 * `stored`: the cell's bytes in the module; every writer that has them passes them (encodeOverLoaded).
 */
export function encodeStoredCell(
  layout: UADEPatternLayout,
  pattern: number,
  row: number,
  channel: number,
  cell: TrackerCell,
  stored?: Uint8Array,
): Uint8Array | null {
  const note = cell.note ?? 0;
  // storeNote takes the grid value itself, so the octave below C-0 (negative values) goes through it too.
  const storable = (note >= 1 && note <= 96) || (!!layout.storeNote && isLowOctaveNote(note));
  if (!transposesNotes(layout) || !storable) {
    const bytes = encodeOverLoaded(layout, cell, stored, channel, pattern, row);
    return bytes.length > 0 ? bytes : null; // no bytes: the encoder has none for this cell (Sound Factory)
  }
  const fields = storedNoteFields(layout, pattern, row, channel, note, cell.instrument || undefined);
  if (!fields) return null;
  const bytes = encodeOverLoaded(layout, { ...cell, ...fields }, stored, channel, pattern, row);
  if (!layout.storeNote && layout.decodeCell && layout.decodeCell(bytes).note !== fields.note) return null;
  return bytes;
}

/** True when the layout's grid notes are not its stored notes (noteOffset or storeNote set). */
export function transposesNotes(layout: UADEPatternLayout): boolean {
  return !!(layout.noteOffset || layout.storeNote);
}

/** The cell fields that store a grid note at a cell (storeNote, else the note minus noteOffset); null when it cannot be stored there. */
export function storedNoteFields(layout: UADEPatternLayout, pattern: number, row: number, channel: number, gridNote: number, instrument?: number): Partial<TrackerCell> | null {
  if (layout.storeNote) return layout.storeNote(pattern, row, channel, gridNote, instrument);
  const offset = layout.noteOffset ? layout.noteOffset(pattern, row, channel, instrument) : 0;
  return offset === null ? null : { note: gridNote - offset };
}

/** The grid note stored fields (from storedNoteFields) play at a cell; null when none. */
export function playedNoteOf(layout: UADEPatternLayout, pattern: number, row: number, channel: number, stored: Partial<TrackerCell>, instrument?: number): number | null {
  if (layout.playedNote) return layout.playedNote(pattern, row, channel, stored, instrument);
  const offset = layout.noteOffset ? layout.noteOffset(pattern, row, channel, instrument) : 0;
  return offset === null || stored.note === undefined ? null : stored.note + offset;
}

/**
 * The grid note a cell's stored bytes show. A layout with playedNote reads its own carrier fields, where a stored 0 may be a
 * real note (Darius Zendeh: index 0 of the period table), so only a noteOffset layout can tell "no note" from the raw note.
 */
export function storedCellNote(layout: UADEPatternLayout, pattern: number, row: number, channel: number, bytes: Uint8Array, instrument?: number): number {
  const stored = layout.decodeCell!(bytes);
  if (!layout.playedNote && !(layout.noteOffset && stored.note >= 1 && stored.note <= 96)) return stored.note;
  return playedNoteOf(layout, pattern, row, channel, stored, instrument) ?? 0;
}

// ─── Cell Offset Calculation ──────────────────────────────────────────────────

/**
 * Compute the file byte offset of a specific cell within the pattern data.
 * Uses custom offset function if provided, otherwise assumes row-major layout.
 */
export function getCellFileOffset(
  layout: UADEPatternLayout,
  pattern: number,
  row: number,
  channel: number,
): number {
  if (layout.getCellFileOffset) {
    return layout.getCellFileOffset(pattern, row, channel);
  }
  const patternByteSize = layout.rowsPerPattern * layout.numChannels * layout.bytesPerCell;
  return layout.patternDataFileOffset
    + pattern * patternByteSize
    + row * layout.numChannels * layout.bytesPerCell
    + channel * layout.bytesPerCell;
}

/**
 * Compute the chip RAM address of a specific cell.
 * moduleBase is read from chip RAM at address 0x100 (SCORE_MODULE_ADDR).
 */
export function getCellChipRamAddr(
  layout: UADEPatternLayout,
  moduleBase: number,
  pattern: number,
  row: number,
  channel: number,
): number {
  return moduleBase + getCellFileOffset(layout, pattern, row, channel);
}

// ─── Standard MOD Cell Decoder ────────────────────────────────────────────────

/**
 * Decode a standard 4-byte MOD cell from chip RAM bytes.
 * Format: [sample_hi:4|period_hi:12] [sample_lo:4|effect:4|param:8]
 * This covers: ProTracker, NoiseTracker, SoundTracker, and all MOD-compatible packers.
 * Notes in ProTracker naming (note 13 = C-1 = 856), the one MOD cell decoder
 * (MODEncoder.decodeMODCell is this function).
 */
export function decodeModCell(bytes: Uint8Array): TrackerCell {
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2], b3 = bytes[3];
  const period = ((b0 & 0x0F) << 8) | b1;
  const instrument = (b0 & 0xF0) | ((b2 >> 4) & 0x0F);
  const effect = b2 & 0x0F;
  const param = b3;
  return {
    note: amigaPeriodToNote(period) as TrackerCell['note'],
    instrument: (instrument || 0) as TrackerCell['instrument'],
    volume: 0 as TrackerCell['volume'],
    effTyp: effect as TrackerCell['effTyp'],
    eff: param as TrackerCell['eff'],
    effTyp2: 0 as TrackerCell['effTyp2'],
    eff2: 0 as TrackerCell['eff2'],
  };
}

/**
 * The effect of a cell for a format that stores the ProTracker number in 4 bits. A higher number has no command there and
 * cut to 4 bits it would be another one (14 33 would play as 04 33), so the cell gets no effect.
 */
export function fourBitEffect(cell: Partial<Pick<TrackerCell, 'effTyp' | 'eff'>>): { effTyp: number; eff: number } {
  const effTyp = cell.effTyp ?? 0;
  return effTyp > 0x0F ? { effTyp: 0, eff: 0 } : { effTyp, eff: cell.eff ?? 0 };
}

// ─── Encoder Registry ─────────────────────────────────────────────────────────

type EncoderFactory = () => (cell: TrackerCell) => Uint8Array;

const encoderRegistry = new Map<string, EncoderFactory>();

/** Register a cell encoder for a format */
export function registerPatternEncoder(formatId: string, factory: EncoderFactory): void {
  encoderRegistry.set(formatId, factory);
}

/** Get a cell encoder for a format (returns undefined if not registered) */
export function getPatternEncoder(formatId: string): ((cell: TrackerCell) => Uint8Array) | undefined {
  const factory = encoderRegistry.get(formatId);
  return factory?.();
}

// ─── Variable-Length Encoder ──────────────────────────────────────────────────
// For formats where cell byte size varies (RLE, duration packing, optional fields).
// Instead of encoding one cell at a time, these encode an entire channel's pattern
// at once because byte boundaries depend on adjacent rows.

export interface VariableLengthEncoder {
  /** Format identifier */
  formatId: string;

  /**
   * Encode all rows of one channel's pattern into a native binary byte stream.
   * @param rows  All TrackerCells for this channel in the pattern
   * @param channel  Channel index (0-based)
   * @returns Encoded byte stream (variable length)
   */
  encodePattern(rows: TrackerCell[], channel: number): Uint8Array;

  /**
   * False when `rows` hold nothing this encoder can pack (a grid that is not the block's own rows): writing the
   * encoding would blank the block's slot. Absent: always true.
   */
  canEncode?(rows: TrackerCell[]): boolean;

  /**
   * Why the format cannot store `cell` on `channel` (a note outside its range, an instrument where the bytes always carry a
   * note), or null when it can. The grid refuses such an edit with this text, so encodePattern never has to substitute a note.
   * `at`: the channel's rows, the row edited and its cell before the edit (`rows` can already hold the new one).
   */
  refuseCell?(cell: TrackerCell, channel: number, at?: { rows: readonly TrackerCell[]; row: number; was?: TrackerCell }): string | null;
}

/** refuseCell of a format whose grid notes first..last have a byte; `alsoStored`: a note-off value it can store. */
export function refuseNotesOutside(first: number, last: number, alsoStored?: number): (cell: TrackerCell) => string | null {
  return ({ note }) => !note || note === alsoStored || (note >= first && note <= last) ? null : 'The format has no such note';
}

/** Dave Lowe shared tick timeline (daveLoweTimeline.ts): see UADEVariablePatternLayout.sectionTimeline. */
export interface DaveLoweSectionTimeline {
  sliceRows: number;
  plays: Array<Array<{ fp: number; start: number; rows: number }>>;
  tails: TrackerCell[][];
}

/**
 * Extended pattern layout for variable-length formats.
 * Uses `variableEncoder` for full-pattern re-serialization instead of
 * per-cell `encodeCell`.  Stores original per-pattern byte sizes for
 * overflow detection during edits.
 */
export interface UADEVariablePatternLayout {
  /** Format identifier */
  formatId: string;

  /** Number of channels in the module */
  numChannels: number;

  /** Total number of file-level patterns/tracks (NOT TrackerSong patterns) */
  numFilePatterns: number;

  /** Rows per pattern (usually 64, but may vary per pattern) */
  rowsPerPattern: number | number[];

  /** Player ticks each row lasts, per song position (see UADEPatternLayout.rowTicks). */
  rowTicks?: readonly (readonly number[])[];

  /** Size of module binary in bytes (for export) */
  moduleSize: number;

  /** The variable-length encoder */
  encoder: VariableLengthEncoder;

  /**
   * File byte offset where each file-level pattern's data starts.
   * filePatternAddrs[filePatIdx] = byte offset from file start.
   * These formats store single-channel patterns, so no per-channel dimension.
   */
  filePatternAddrs: number[];

  /**
   * Formats whose grid is a reading of the player (a simulation, not a cell array): each grid note cell and the file byte
   * of the command that played it, with the note the grid showed. A note edit is that byte moved by the cell's change.
   * `base`: for a format whose byte is a table index plus a per-voice offset (Voodoo Supreme transpose), the offset in force.
   * `transpose`: for a format whose grid note is the byte plus a per-position transpose in semitones (Mark II row table): cells
   * sharing an offset show one byte at different transposes, so a shared edit is moved by the difference (sharedCellEdits.ts).
   * `note` 0: a step that shows no note but can take one (Mark II slide / hold / tied step).
   */
  noteBytes?: Array<{ pattern: number; channel: number; row: number; offset: number; note: number; base?: number; transpose?: number; col?: number; porta?: boolean; cut?: boolean; /** Instrument in force here, shown with a note (Desire: a note brings none). */ instrument?: number }>;

  /**
   * With noteBytes: two note cells with the same file offset and base are one stored note (a track played several times), so a
   * note edit of one is carried to the others in the same undo step (sharedCellEdits.ts). Only the note of each column is stored.
   */
  propagateSharedCells?: boolean;

  /**
   * With noteBytes + propagateSharedCells: the other columns a stored byte shows. Cells with one `offset` and `fields` share that
   * byte, so an edit of those fields in one is carried to the others (sharedCellEdits.ts).
   * `base`, `max` (Jason Brooke): the stored byte is the shown value + base, and the value runs from 0 to max.
   */
  columnBytes?: Array<{ pattern: number; channel: number; row: number; offset: number; fields: Array<'instrument' | 'volume' | 'effTyp' | 'eff' | 'effTyp2' | 'eff2' | 'eff3' | 'eff4' | 'eff5' | 'eff6' | 'eff7' | 'eff8'>; base?: number; max?: number }>;

  /**
   * SidMon II: rows a command holds (a speed byte after a note, or a standalone rest). A note on a held row splits the hold in
   * two: the speed byte at `at` is cut to the rows before it and a new note command is inserted behind it (the pattern stream
   * grows; `stream` says where the pointer table and the stream live so they can be moved).
   * EMS v6: `at` is the command (note, glide or tie) that lasts `span` + 1 rows; the split is speed commands around it, and
   * holds with one `at` are one stored command (sharedCellEdits shows a typed note at each play).
   */
  holds?: Array<{ pattern: number; channel: number; row: number; span: number; at: number; standalone: boolean; transpose: number; soundTranspose: number; /** EMS v6: the grid instrument in force (a typed note with another one gets an instrument command). */ instrument?: number }>;
  /** Semitones the player adds to the typed grid note at (pattern,row,channel) (docs/FORMAT_TYPED_NOTE_GRID.md). */
  playTranspose?: (pattern: number, row: number, channel: number) => number;
  /** Instrument numbers the player adds to the typed grid instrument at (pattern,row,channel) (PumaTracker order instrTranspose). */
  playInstrumentTranspose?: (pattern: number, row: number, channel: number) => number;
  /** PumaTracker: semitones the typed grid instrument at (pattern,row,channel) sounds above the name of its period (the wave it loops). */
  waveShift?: (pattern: number, row: number, channel: number, instrument: number) => number;
  stream?: { dataStart: number; pointersAt: number; count: number };
  /** Ben Daglish: the u16 track offset table (`base` + entry = a track's file offset), so a grown track can be moved to the file end and repointed. */
  trackTable?: { pointersAt: number; base: number };
  /** Steve Barrett: per note cell, the file offsets of its event's command byte and envelope prefix (-1: none), so an edited effect is written back in place. */
  commandBytes?: Array<{ pattern: number; channel: number; row: number; cmd: number; env: number }>;
  /** Dave Lowe: per file pattern, the file offsets of the u32 big-endian pointers (value = address - `base`) that reach it, so a grown section can move to the file end. */
  sectionRefs?: { base: number; at: number[][] };
  /**
   * Dave Lowe: the grid is one shared tick timeline (daveLoweTimeline.ts) cut into `sliceRows`-row patterns, not one pattern
   * per position, so trackMap does not name a cell's section. `plays[ch]`: each section play of the channel (file pattern,
   * first global row, rows); `tails[fp]`: the section's zero-time tail rows the grid does not draw. An edited cell re-encodes
   * the section play that covers it (layoutPatch.ts).
   */
  sectionTimeline?: DaveLoweSectionTimeline;
  /**
   * Steve Turner: per grid (pattern, channel) the block it plays: its file offset, the OFFTBL word that reaches it (value =
   * block offset - `base`, signed 16-bit), and the duration and player instrument in force at its start, and the note each $B0-$CF trigger shows (row, note), so a block that
   * grows (a pitch on an instrument trigger, a note on a held row) can be rebuilt, moved to the file end and repointed.
   */
  steveTurnerBlocks?: { base: number; entries: Array<{ pattern: number; channel: number; start: number; refAt: number; durIn: number; instIn: number; triggerNotes: Array<[number, number]> }> };

  /**
   * Original byte sizes of each file-level pattern's encoded data.
   * filePatternSizes[filePatIdx] = byte count.
   * Re-encoded data must fit within this limit (overflow = reject edit).
   */
  filePatternSizes: number[];

  /**
   * Map from (TrackerSong patternIdx, channelIdx) → file-level pattern index.
   * trackMap[trackerPatIdx][chIdx] = filePatIdx.
   * Multiple tracker patterns may reference the same file pattern (shared tracks).
   * -1 means no track assigned (empty channel).
   */
  trackMap: number[][];

  /**
   * Canonical carrier rows for each file-level pattern/block, byte-exact source
   * of truth for the encoder. Used by formats whose display grid is decoupled from
   * the on-disk command stream (e.g. Rob Hubbard: a channel's block straddles
   * pattern boundaries on the shared tick timeline, so its carriers cannot live in
   * one pattern's rows). `encoder.encodePattern(blockRows[fp], ch)` reproduces the
   * block bytes verbatim. Optional: formats whose display cells ARE the carriers
   * (most variable formats) leave this undefined and encode grid rows directly.
   */
  blockRows?: TrackerCell[][];

  /**
   * Original packed bytes for each file-level block, parallel to `blockRows`
   * (`blockRawBytes[fp]` covers `[filePatternAddrs[fp], +filePatternSizes[fp])`).
   *
   * The structural raw-block carrier: variable formats whose packer cannot
   * byte-exactly reproduce the on-disk stream (RLE run choices, many-to-one
   * effect maps, optional-field packing — e.g. UltraTracker's 0xFC repeat runs)
   * stash the original block bytes here. {@link encodeVariableBlock} emits them
   * VERBATIM when the block's rows still match the parsed baseline (`blockRows[fp]`)
   * — so an UNEDITED module round-trips byte-for-byte — and falls back to the
   * format's real packer the moment any cell in the block is edited. This is the
   * per-cell carrier pattern (period/pan/cutoff) generalised to a whole variable
   * block: the baseline is the decode, edits fall back, nothing is faked.
   *
   * Optional: leave undefined for formats whose encoder is already a byte-exact
   * inverse (they encode `blockRows`/grid rows directly).
   */
  blockRawBytes?: Uint8Array[];
}

/** Compare the editable fields of two cells (ignores display-only / carrier data). */
export function cellFieldsEqual(a: TrackerCell, b: TrackerCell): boolean {
  return (a.note ?? 0) === (b.note ?? 0)
    && (a.instrument ?? 0) === (b.instrument ?? 0)
    && (a.volume ?? 0) === (b.volume ?? 0)
    && (a.effTyp ?? 0) === (b.effTyp ?? 0)
    && (a.eff ?? 0) === (b.eff ?? 0)
    && (a.effTyp2 ?? 0) === (b.effTyp2 ?? 0)
    && (a.eff2 ?? 0) === (b.eff2 ?? 0)
    && (a.effTyp3 ?? 0) === (b.effTyp3 ?? 0)
    && (a.eff3 ?? 0) === (b.eff3 ?? 0)
    && (a.effTyp4 ?? 0) === (b.effTyp4 ?? 0)
    && (a.eff4 ?? 0) === (b.eff4 ?? 0)
    && (a.effTyp5 ?? 0) === (b.effTyp5 ?? 0)
    && (a.eff5 ?? 0) === (b.eff5 ?? 0);
}

/** True when `rows` is content-identical to the parsed baseline (block is unedited). */
function rowsUnedited(rows: TrackerCell[], baseline: TrackerCell[]): boolean {
  if (rows.length !== baseline.length) return false;
  for (let i = 0; i < rows.length; i++) {
    if (!cellFieldsEqual(rows[i], baseline[i])) return false;
  }
  return true;
}

/**
 * Encode one variable-length block, preferring the structural raw-block carrier.
 *
 * When the layout carries original bytes for block `fp` AND `rows` still match the
 * parsed baseline (`blockRows[fp]`), the original bytes are returned verbatim — an
 * unedited block round-trips byte-for-byte even when the format's packer is lossy.
 * Any edit makes `rows` diverge from the baseline, so the real packer runs instead.
 *
 * Used by BOTH the round-trip harness and the live chip-RAM rewrite path
 * (`patchModuleByVariableLayout`) so the measured behaviour and the
 * exported behaviour are the same.
 */
export function encodeVariableBlock(
  layout: UADEVariablePatternLayout,
  fp: number,
  rows: TrackerCell[],
  channel: number,
): Uint8Array {
  const raw = layout.blockRawBytes?.[fp];
  const baseline = layout.blockRows?.[fp];
  if (raw && baseline && rowsUnedited(rows, baseline)) return raw;
  return layout.encoder.encodePattern(rows, channel);
}

const variableEncoderRegistry = new Map<string, VariableLengthEncoder>();

/** Register a variable-length encoder for a format */
export function registerVariableEncoder(encoder: VariableLengthEncoder): void {
  variableEncoderRegistry.set(encoder.formatId, encoder);
}

/** Get a variable-length encoder for a format */
export function getVariableEncoder(formatId: string): VariableLengthEncoder | undefined {
  return variableEncoderRegistry.get(formatId);
}

// ─── Registry Introspection ───────────────────────────────────────────────────
// Read-only accessors over the two encoder registries. Used by the mass
// round-trip harness (src/engine/uade/__tests__/encoderRoundtrip.harness.test.ts)
// to enumerate every registered codec and verify it against a real fixture.
// These do not change registration behavior — they only list what is present.
// NOTE: registration is a module side-effect; a caller must have imported the
// encoder modules (directly or via a barrel) before these return a full list.

/** List every formatId registered via registerPatternEncoder (fixed-length codecs). */
export function listPatternEncoderFormatIds(): string[] {
  return Array.from(encoderRegistry.keys()).sort();
}

/** List every formatId registered via registerVariableEncoder (variable-length codecs). */
export function listVariableEncoderFormatIds(): string[] {
  return Array.from(variableEncoderRegistry.keys()).sort();
}

/**
 * List every registered encoder formatId across BOTH registries, tagged by kind.
 * `fixed` = per-cell encodeCell codec; `variable` = whole-pattern encoder.
 */
export function listRegisteredEncoderFormatIds(): { formatId: string; kind: 'fixed' | 'variable' }[] {
  const out: { formatId: string; kind: 'fixed' | 'variable' }[] = [];
  for (const id of listPatternEncoderFormatIds()) out.push({ formatId: id, kind: 'fixed' });
  for (const id of listVariableEncoderFormatIds()) out.push({ formatId: id, kind: 'variable' });
  return out;
}
