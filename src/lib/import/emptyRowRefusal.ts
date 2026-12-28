/**
 * Formats whose stream has one stored event per sounding row and whose writer cannot insert another (ADD_ON_EMPTY_ROW
 * 'fail' or 'some'): a note typed on a row without a stored note has no byte. The export would drop it, so the grid refuses it.
 */
import type { TrackerCell } from '@/types';
import { encodeStoredCell, getCellFileOffset, storedCellNote, type UADEPatternLayout, type UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { ADD_ON_EMPTY_ROW } from './gridProvenance';
import { moduleHeldIn } from '@/engine/formatFileDataFields';
import { isUnwritableA2m } from '@/lib/export/A2mExporter';
import { isNonEditableMode } from '@/lib/tracker/nonEditableModes';
import { SM_FX } from './formats/soundMasterEffectGlyphs';

const refuses = (formatId: string): boolean => ['fail', 'some'].includes(ADD_ON_EMPTY_ROW[formatId]);

/** The cells with a stored byte that takes a note: the variable layout's noteBytes and its one-byte rests (holds of span 0). Built once per loaded song. */
const noteCells = new WeakMap<UADEVariablePatternLayout, Set<string>>();

/** Why `note`, typed over `was`, has no byte in the module at this cell, or null when it has one (or nothing changed). */
export function emptyRowRefusal(
  layout: UADEPatternLayout | null | undefined, variable: UADEVariablePatternLayout | null | undefined,
  pattern: number, channel: number, row: number, note: number, was: number,
): string | null {
  if (note === 0 || note === was) return null;
  const reason = 'The module has no note stored on this row';
  if (variable?.noteBytes && refuses(variable.formatId)) {
    let cells = noteCells.get(variable);
    if (!cells) noteCells.set(variable, cells = new Set([...variable.noteBytes, ...(variable.holds ?? []).filter((h) => h.span === 0)].map((n) => `${n.pattern}:${n.channel}:${n.row}`)));
    return cells.has(`${pattern}:${channel}:${row}`) ? null : reason;
  }
  if (layout?.getCellFileOffset && refuses(layout.formatId)) {
    return layout.getCellFileOffset(pattern, row, channel) < 0 ? reason : null;
  }
  return null;
}

/** The instrument and the effects `cell` adds to a row without a note: the field's name, and the cell without the new value. */
function typedAlone(cell: TrackerCell, was: TrackerCell | undefined): Array<['instrument' | 'effect', TrackerCell, 'effTyp' | 'effTyp2' | null]> {
  const out: Array<['instrument' | 'effect', TrackerCell, 'effTyp' | 'effTyp2' | null]> = [];
  if (cell.instrument && cell.instrument !== (was?.instrument ?? 0)) out.push(['instrument', { ...cell, instrument: was?.instrument ?? 0 }, null]);
  for (const [typ, val] of [['effTyp', 'eff'], ['effTyp2', 'eff2']] as const) {
    const [t, v, t0, v0] = [cell[typ] ?? 0, cell[val] ?? 0, was?.[typ] ?? 0, was?.[val] ?? 0];
    if ((t || v) && (t !== t0 || v !== v0)) out.push(['effect', { ...cell, [typ]: t0, [val]: v0 }, typ]);
  }
  return out;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const lostField = (name: string): string => `The format cannot store this ${name} on a row without a note`;

/**
 * What an edit can put into the file, for formats whose exporter writes events itself (the layout's encoder says nothing about them).
 * Taken from each format's event encoding and its writer in src/lib/export, never from measured losses.
 * 'withNote': the value is part of a note event. 'withEvent': it changes an event the row already has. 'never': no edit writes it.
 */
interface FieldStore {
  instrument?: 'withNote' | 'never';
  effect?: 'withNote' | 'withEvent' | 'never';
  /** The effect types the file has a code for, first and second effect column (absent = no limit known here). */
  effTyp?: readonly number[];
  effTyp2?: readonly number[];
  /** The highest value the effect parameter has bits for. */
  maxEff?: number;
  /** Effect types that are bits of a note's bytes. */
  onNote?: readonly number[];
  /** The notes the file has a value for. */
  notes?: readonly [number, number];
  /** The exporter writes every field of every row itself: the encoder's bytes prove no loss. */
  writesRows?: true;
}
const NOTES_ONLY: FieldStore = { instrument: 'never', effect: 'never' };
const WITH_NOTE: FieldStore = { instrument: 'withNote', effect: 'withNote' };
const FIELD_STORE: Readonly<Record<string, FieldStore>> = {
  // Only the note byte of an event is written back.
  jankoMrsicFlogel: NOTES_ONLY, specialFX: NOTES_ONLY, artAndMagic: NOTES_ONLY, seanConran: NOTES_ONLY, benDaglishSID: NOTES_ONLY,
  krisHatlelid: NOTES_ONLY, uade_vss: NOTES_ONLY, dtl: NOTES_ONLY,
  steveBarrett: { instrument: 'never' }, monotone: { instrument: 'never' },
  // Instrument and effects are fields of a note event.
  fredEditor: WITH_NOTE, hippelCoSo: WITH_NOTE, hippel: WITH_NOTE, jochenHippelST: WITH_NOTE, activisionPro: WITH_NOTE, maxTrax: WITH_NOTE,
  inStereo1: WITH_NOTE, inStereo2: WITH_NOTE, // a line without a note is an empty line
  actionamics: { instrument: 'withNote' }, amosMusicBank: { instrument: 'withNote' }, amComposer: { instrument: 'withNote' },
  tonyWilliams: { instrument: 'withNote' }, digitalMugician: { instrument: 'withNote' }, musicAssembler: { instrument: 'withNote' },
  steveTurner: { instrument: 'withNote' }, timFollin: { instrument: 'withNote' }, oktalyzer: { instrument: 'withNote' },
  // Rows without a note: hold, a raw note byte, and in the fixed-row variant the break and the speed. Portamento and legato are note flags.
  soundMaster: { instrument: 'withNote', effTyp: [3, 13, 15, SM_FX.hold, SM_FX.legato, SM_FX.rawNote], onNote: [3, SM_FX.legato] },
  robHubbard: { instrument: 'withNote', effect: 'never' }, tfmMusicMaker: { instrument: 'withNote', effect: 'never' },
  c67: { effect: 'never' }, sidMon2: { effect: 'never' },
  organya: { instrument: 'never', effect: 'withEvent' },
  piyoPiyo: { instrument: 'never', effTyp: [], effTyp2: [8] }, // the pan byte of the record
  soundControl: WITH_NOTE, // rows between two events are a wait count
  // Effect codes the file has.
  soundMon: { instrument: 'withNote', effTyp: [0, 1, 2, 4, 11, 14, 15] }, // the volume is the volume column
  pumaTracker: { effTyp: [1, 2, 12] }, // the speed belongs to the order list
  musicLine: { effTyp: [1, 2, 3, 10, 12, 15], effTyp2: [1, 2, 3, 10, 12, 15] },
  tme: { effTyp: [0, 1, 2, 3], effTyp2: [12] },
  davidHanney: { maxEff: 0x0F }, // one byte: command nibble and parameter nibble
  dss: { notes: [1, 48] }, // the period table has 48 entries
  digiBooster: { writesRows: true }, // packed patterns are packed again with the row in them
  // The block pool takes instrument and effects; an instrument byte is staged for the next note, so a row without one never shows it.
  sunTronic: { instrument: 'withNote', writesRows: true },
};

/** Formats that carry neither a pattern layout nor a registered id: the module field their exporter is chosen by. */
const FORMAT_OF_FIELD = { dtlFileData: 'dtl', dssFileData: 'dss', tfmFileData: 'tfmMusicMaker', maxTraxFileData: 'maxTrax' } as const;
export function formatOfHeldModule(holder: object): string | null {
  for (const [field, id] of Object.entries(FORMAT_OF_FIELD)) if (moduleHeldIn(holder, field)) return id;
  return null;
}

/**
 * Why no edit of the loaded song can reach its player, or null. The engine plays the loaded file and nothing writes the grid
 * into it: the scope view songs (SAP, S98: a player program or a register log), V2M (V2MExporter writes
 * a file, the running player is not reloaded with it) and the AdLib Tracker 2 versions without an encoder.
 */
export function noWriterRefusal(holder: { editorMode?: string; v2mFileData?: ArrayBuffer | null; adplugFileData?: ArrayBuffer | null }): string | null {
  return isNonEditableMode(holder.editorMode) || holder.v2mFileData || isUnwritableA2m(holder.adplugFileData)
    ? 'Pattern edits cannot be saved in this file, so they would not be heard' : null;
}

/** Why the file of `formatId` has no place for what was typed over `was`, or null. A typed note may bring its instrument along. */
export function fieldStoreRefusal(formatId: string | null | undefined, cell: TrackerCell, was: TrackerCell | undefined): string | null {
  const rule = formatId ? FIELD_STORE[formatId] : undefined;
  if (!rule) return null;
  const note = cell.note ?? 0, sameNote = note === (was?.note ?? 0);
  if (rule.notes && !sameNote && isNote(note) && (note < rule.notes[0] || note > rule.notes[1])) return 'The format has no such note';
  if (rule.maxEff !== undefined && (cell.eff ?? 0) !== (was?.eff ?? 0) && (cell.eff ?? 0) > rule.maxEff) {
    return `The format stores effect values up to ${rule.maxEff.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  if (note && !sameNote) return null;
  for (const [name, , column] of typedAlone(cell, was)) {
    const how = rule[name];
    if (how === 'never') return `The format cannot store this ${name}`;
    if (how === 'withNote' && !note) return lostField(name);
    if (how === 'withEvent' && !note && !was?.volume && !was?.effTyp && !was?.effTyp2) return lostField(name);
    if (column && !note && rule.onNote?.includes(cell[column] ?? 0)) return lostField(name);
    const types = column && rule[column];
    if (types && !types.includes(cell[column] ?? 0)) return 'The format has no such effect';
  }
  return null;
}

/** Why a fixed cell loses the instrument or effect typed on a row without a note: the patcher writes the same with and without it, or the format's own reader sees no difference. */
function lostInCell(
  layout: UADEPatternLayout, pattern: number, channel: number, row: number, offset: number,
  cell: TrackerCell, was: TrackerCell | undefined, stored: Uint8Array | undefined, module: Uint8Array | null,
): string | null {
  if (layout.growCell) {
    // The module comes back as it was: nothing was put in, and no reason given (a reason is an export warning).
    return module && offset < 0 && typedAlone(cell, was).length > 0 && layout.growCell(module, pattern, row, channel, cell) === module ? 'The module has no place for this row' : null;
  }
  if (layout.encodeOverStored && offset >= 0 && !stored) return null;
  // What patchModuleByLayout writes for a cell: the effect patches, and the cell's own bytes.
  const written = (c: TrackerCell): { patches: string; bytes: Uint8Array | null } => {
    const fx = layout.effectPatches?.(pattern, row, channel, c);
    return { patches: JSON.stringify(fx?.patches ?? []), bytes: offset < 0 || fx?.noteUnchanged ? null : encodeStoredCell(layout, pattern, row, channel, c, stored) };
  };
  const read = (name: string, bytes: Uint8Array): string => {
    const c = layout.decodeCell!(bytes);
    return (name === 'instrument' ? [c.instrument] : [c.effTyp, c.eff, c.effTyp2, c.eff2]).map((v) => v ?? 0).join();
  };
  for (const [name, without] of typedAlone(cell, was)) {
    const a = written(cell), b = written(without);
    if (a.patches !== b.patches) continue;
    if (!a.bytes || !b.bytes) { if (!a.bytes && !b.bytes) return offset < 0 ? 'The module has no place for this row' : lostField(name); continue; }
    if (sameBytes(a.bytes, b.bytes) || (layout.decodeCell?.length === 1 && read(name, a.bytes) === read(name, b.bytes))) return lostField(name);
  }
  return null;
}

/** A packed stream that comes out the same with and without the instrument or effect typed on a row without a note has no byte for it. */
function lostInStream(variable: UADEVariablePatternLayout, channel: number, cell: TrackerCell, was: TrackerCell | undefined): string | null {
  const { encoder } = variable;
  const encode = (c: TrackerCell): Uint8Array | null => (encoder.canEncode && !encoder.canEncode([c]) ? null : encoder.encodePattern([c], channel));
  for (const [name, without] of typedAlone(cell, was)) {
    const bytes = encode(cell), same = encode(without);
    // Nothing packed at all: the encoder works from stored command bytes, so one row says nothing.
    if (bytes?.length && same && sameBytes(bytes, same)) return lostField(name);
  }
  return null;
}

const isNote = (note: number): boolean => note >= 1 && note <= 96;

/**
 * Why the format's cell bytes cannot hold `cell`, or null when they can: the bytes would read back as another note than the one
 * typed (a note outside the range), or as a note where the cell has none. `module`: the loaded bytes, for encoders that keep part of them.
 * `rows`: the channel's rows, for streams where the rows before decide what this one can hold.
 */
export function cellStoreRefusal(
  layout: UADEPatternLayout | null | undefined, variable: UADEVariablePatternLayout | null | undefined,
  pattern: number, channel: number, row: number, cell: TrackerCell, was: TrackerCell | undefined, module: Uint8Array | null,
  rows?: readonly TrackerCell[],
): string | null {
  const writesRows = !!FIELD_STORE[(layout ?? variable)?.formatId ?? '']?.writesRows;
  if (variable) return variable.encoder.refuseCell?.(cell, channel, rows && { rows, row, was }) ?? (cell.note || writesRows ? null : lostInStream(variable, channel, cell, was));
  if (!layout || layout.writeCell) return null; // writeCell places its own bytes
  const offset = getCellFileOffset(layout, pattern, row, channel);
  const patched = layout.effectPatches?.(pattern, row, channel, cell);
  const stored = module && offset >= 0 && offset + layout.bytesPerCell <= module.length ? module.slice(offset, offset + layout.bytesPerCell) : undefined;
  if (!cell.note && !(writesRows && offset < 0)) {
    const lost = lostInCell(layout, pattern, channel, row, offset, cell, was, stored, module);
    if (lost) return lost;
  }
  if (offset < 0) return null;
  if (patched?.noteUnchanged) return null;
  if (layout.encodeOverStored && !stored) return null;
  const bytes = encodeStoredCell(layout, pattern, row, channel, cell, stored);
  // A row that takes the note by growing the module is not limited to the cell's own bytes.
  const grows = !!(layout.insertNote || layout.growCell);
  if (!bytes) return grows ? null : 'The format has no such note here';
  // decodeCell with a file offset reads the note from the walk that loaded the song, not from the bytes alone.
  if (!layout.decodeCell || layout.decodeCell.length > 1 || (cell.note && cell.note === was?.note)) return null;
  const readBack = (from: Uint8Array, instrument: number): number => storedCellNote(layout, pattern, row, channel, from, instrument || undefined);
  // A layout that does not read back what is already in the cell (its note, or no note) says nothing about the new one.
  if (was) {
    const before = encodeStoredCell(layout, pattern, row, channel, was, stored);
    const got = before ? readBack(before, was.instrument) : -1;
    if (isNote(was.note) ? got !== was.note : isNote(got)) return null;
  }
  const note = readBack(bytes, cell.instrument);
  if (!cell.note) return isNote(note) ? 'The format stores this row only together with a note' : null;
  return !isNote(cell.note) || note === cell.note || grows ? null : 'The format has no such note';
}
