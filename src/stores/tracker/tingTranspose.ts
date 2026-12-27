/**
 * tingTranspose.ts - transpose of an Up Rough Ting note. Its cell note names a pad and effect K the key the pad plays at,
 * so transpose moves K and never the note. Every transpose of the pattern grid goes through transposeCellPatch.
 */
import type { ChannelData, TrackerCell } from '@typedefs';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_FIRST_NOTE } from '@engine/upRoughTing/upRoughTingParams';
import { tingValue } from '@engine/upRoughTing/upRoughTingKit';
import { getInstrumentStoreRefOrNull } from '../storeAccess';

const COLUMNS = [
  ['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'],
  ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8'],
] as const;
const KEY_MAX = 127;

type Rows = Pick<ChannelData, 'rows'>;

/** The instrument number the row plays: its own, or the last one set above it in the pattern. 0: none. */
export function instrumentAt(channel: Rows, row: number): number {
  let above = row;
  while (above > 0 && !channel.rows[above].instrument) above--;
  return channel.rows[above].instrument;
}

// late-bound: a static import of the instrument store pulls the pattern tools into its import cycle
const instrumentOf = (id: number) => (id ? getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === id) : undefined);
const keyColumn = (cell: TrackerCell) => COLUMNS.find(([typ]) => cell[typ] === TING_FX.key);
const freeColumn = (cell: TrackerCell) => COLUMNS.find(([typ, eff]) => !cell[typ] && !cell[eff]);

/** The key the Ting note at `row` plays at (K, else the root note of its pad) and the effect column for K. Null: no Ting note. */
function tingNote(channel: Rows, row: number): { key?: number; column?: (typeof COLUMNS)[number] } | null {
  const cell = channel.rows[row];
  const instrument = instrumentOf(instrumentAt(channel, row));
  const held = keyColumn(cell);
  // K belongs to Ting alone, so a note that has it is one even when no instrument number is found
  if (instrument ? instrument.synthType !== 'UpRoughTing' : !held) return null;

  const column = held ?? freeColumn(cell);
  const pad = (noteValueToMidi(cell.note) ?? -1) - UP_ROUGH_TING_FIRST_NOTE;
  if (pad < 0 || pad >= UP_ROUGH_TING_BLOCKS.pad) return { column };
  return { column, key: held ? cell[held[1]] ?? 0 : tingValue(instrument?.upRoughTing ?? {}, 'pad', pad, 'rootNote') };
}

/**
 * What transpose writes into the note cell at `row`: K moved, or a new K from the root note of the pad. Null: no Ting note,
 * the caller moves the note. An empty patch: a Ting note with no room for K, or no pad; it stays as it is.
 * shortcut: a note without an instrument number looks up to the top of its pattern only, extend when a Ting note is reported to move its pad
 * shortcut: K takes the first free effect column, which the grid may not show when the first ones are in use
 */
export function tingTransposePatch(channel: Rows, row: number, semitones: number): Partial<TrackerCell> | null {
  const ting = tingNote(channel, row);
  if (!ting) return null;
  if (!ting.column || !semitones || ting.key === undefined) return {};
  return { [ting.column[0]]: TING_FX.key, [ting.column[1]]: Math.min(KEY_MAX, Math.max(0, ting.key + semitones)) };
}

/**
 * What a move of the note in `from` to the cell `to` writes for effect K: the K of `from`, or the K of `to` taken away
 * when `from` has none. Null: `to` has no free effect column.
 */
export function tingKeyPatch(from: TrackerCell, to: TrackerCell): Partial<TrackerCell> | null {
  const key = keyColumn(from), held = keyColumn(to);
  if (!key) return held ? { [held[0]]: 0, [held[1]]: 0 } : {};
  const column = held ?? freeColumn(to);
  return column ? { [column[0]]: TING_FX.key, [column[1]]: from[key[1]] ?? 0 } : null;
}

/** Semitones to move by, or a function of the pitch (MIDI note) that sounds; `ting`: the pitch is the key of a pad. */
export type PitchShift = number | ((pitch: number, ting: boolean) => number);

/**
 * The one transpose of a cell, all note columns: what it writes, empty when nothing moves. Only pitched notes move, never a
 * release or an off. A note that would leave c_1 to B-7 stays as typed. A Ting note keeps its pad and moves K; a Ting note
 * in a further column stays, because a row has one K and it belongs to the first column.
 * `moves` filters by note and instrument number; a further column without a number has the number of the cell.
 */
export function transposeCellPatch(
  channel: Rows, row: number, shift: PitchShift, moves: (note: number, instrument: number) => boolean = () => true,
): Partial<TrackerCell> {
  const cell = channel.rows[row];
  const by = typeof shift === 'number' ? () => shift : shift;
  const ting = tingNote(channel, row);
  const moved = (note: number, instrument: number): number => {
    const pitch = noteValueToMidi(note);
    return pitch === null || !moves(note, instrument) ? note : midiToNoteValue(pitch + by(pitch, false)) || note;
  };

  const patch: Partial<TrackerCell> = {};
  if (!ting) {
    const note = moved(cell.note, cell.instrument);
    if (note !== cell.note) patch.note = note;
  } else if (ting.key !== undefined && moves(cell.note, cell.instrument)) {
    Object.assign(patch, tingTransposePatch(channel, row, by(ting.key, true)));
  }
  let changed = false;
  const extraNotes = cell.extraNotes?.map((column) => {
    if (column.instrument ? instrumentOf(column.instrument)?.synthType === 'UpRoughTing' : ting) return column;
    const was = column.note ?? 0, note = moved(was, column.instrument || cell.instrument);
    if (note === was) return column;
    changed = true;
    return { ...column, note };
  });
  if (changed) patch.extraNotes = extraNotes;
  return patch;
}
