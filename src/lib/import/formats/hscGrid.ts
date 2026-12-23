/**
 * hscGrid.ts - HSC-Tracker song (.hsc): the grid is the stored patterns, 64 rows of 9 voices, as the player reads them
 * (AdPlug 2.4 hsc.cpp; format document thoughts/shared/design/format-docs/web/adplug/hsc.txt).
 *
 * - A stored cell is two bytes, note and effect. Note 1 is C-0 ("the value to be added to C-0 minus 1").
 * - Note 80 makes the effect byte an instrument number. Such a row plays no note and has no effect, so the grid shows a
 *   row with an instrument only, and a cell with an instrument next to a note or an effect cannot be stored.
 * - The effect byte is shown whole (HSC_EFFECT), also the values the player ignores.
 * - 7F is the pause. The player also pauses on 61-7E; those show as note off too, and keep their byte until the note is changed.
 * - The file has no signature: the name ending and the size decide, as in the player.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { NOTE_HIGHEST, NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { HSC_EFFECT } from './cmfEffectGlyphs';
import { joEffectsOf, joEmptyCell, type JoEdit } from './jesperOlsenCells';

export const HSC_FORMAT_ID = 'hscTracker';
export const HSC_VOICES = 9;
export const HSC_ROWS = 64;
export const HSC_MAX_PATTERNS = 50;
export const HSC_MAX_POSITIONS = 50;
export const HSC_PATTERN_BYTES = HSC_ROWS * HSC_VOICES * 2;
/** Timer interrupts of the player per second. */
export const HSC_UPDATES_PER_SECOND = 18.2;
/** Updates a row lasts until the song sets its own speed. */
export const HSC_START_SPEED = 2;
const INSTRUMENTS = 128;
const INSTRUMENT_BYTES = 12;
const ORDER = INSTRUMENTS * INSTRUMENT_BYTES;
export const HSC_PATTERNS_AT = ORDER + 51;
const LARGEST_FILE = 59188;
const SET_INSTRUMENT = 0x80;
const PAUSE = 0x7f;
const END = 0xff;

/** True for a file the player loads as an HSC-Tracker song. */
export const isHscFile = (data: Uint8Array, filename: string): boolean =>
  /\.hsc$/i.test(filename) && data.length >= HSC_PATTERNS_AT + HSC_PATTERN_BYTES && data.length <= LARGEST_FILE;

export const hscPatternCount = (data: Uint8Array): number =>
  Math.min(HSC_MAX_PATTERNS, Math.floor((data.length - HSC_PATTERNS_AT) / HSC_PATTERN_BYTES));

/** The patterns played before the entry that ends the list, and that entry: FF, or 80-B1 for a jump to a position. */
export function hscOrder(data: Uint8Array): { positions: number[]; end: number } {
  const count = hscPatternCount(data), positions: number[] = [];
  for (let i = 0; i < HSC_MAX_POSITIONS; i++) {
    const entry = data[ORDER + i];
    if ((entry & 0x7f) >= count) return { positions, end: END };
    if (entry & 0x80) return { positions, end: entry };
    positions.push(entry);
  }
  return { positions, end: END };
}

/** The song's order list in the file, closed with its own end entry. */
export function hscWriteOrder(data: Uint8Array, positions: readonly number[], end: number): void {
  data.set(positions, ORDER);
  if (positions.length < HSC_MAX_POSITIONS) data[ORDER + positions.length] = end;
}

/** File offset of each register of an instrument, in the order 20 40 60 80 E0 (modulator, then carrier) and C0. */
const REGISTERS = [1, 0, 3, 2, 5, 4, 7, 6, 10, 9, 8];

/** The registers of an instrument. The stored level bytes 40 hold their scaling bits the way the tracker does (bit 6 flips bit 7). */
export function hscInstrumentRegisters(data: Uint8Array, instrument: number): Uint8Array {
  return Uint8Array.from(REGISTERS, (r) => {
    const v = data[instrument * INSTRUMENT_BYTES + r];
    return r === 2 || r === 3 ? v ^ (v & 0x40) << 1 : v;
  });
}

function cellOf(note: number, effect: number): TrackerCell {
  const cell = joEmptyCell();
  if (note & 0x80) return { ...cell, instrument: effect + 1 };
  if (note) cell.note = note > NOTE_HIGHEST ? NOTE_OFF_VALUE : note;
  if (effect) { cell.effTyp = HSC_EFFECT; cell.eff = effect; }
  return cell;
}

const refuse = (refusal: string): JoEdit => ({ patches: [], refusal });

function editOf(at: number, stored: number, cell: TrackerCell): JoEdit {
  if (cell.volume) return refuse('HSC-Tracker has no volume column');
  const effects = joEffectsOf(cell);
  if (cell.instrument) {
    if (cell.note || effects.length) return refuse('HSC-Tracker changes the instrument on a row of its own, without a note or an effect');
    if (cell.instrument > INSTRUMENTS) return refuse(`HSC-Tracker has ${INSTRUMENTS} instruments`);
    return { patches: [[at, SET_INSTRUMENT], [at + 1, cell.instrument - 1]], refusal: null };
  }
  if (cell.note < 0) return refuse('the lowest note of HSC-Tracker is C-0');
  if (cell.note > NOTE_OFF_VALUE) return refuse('HSC-Tracker has a note off, no other way to end a note');
  if (effects.length > 1) return refuse('HSC-Tracker stores one effect in a row');
  const [type, value] = effects[0] ?? [HSC_EFFECT, 0];
  if (type !== HSC_EFFECT) return refuse('this is not an effect of HSC-Tracker; its effects are the two digits after H');
  const kept = !(stored & 0x80) && cellOf(stored, 0).note === cell.note;
  return { patches: [[at, kept ? stored : cell.note === NOTE_OFF_VALUE ? PAUSE : cell.note], [at + 1, value & 0xff]], refusal: null };
}

function layoutOf(data: Uint8Array): UADEPatternLayout {
  const at = (p: number, r: number, ch: number) => HSC_PATTERNS_AT + p * HSC_PATTERN_BYTES + (r * HSC_VOICES + ch) * 2;
  const stored = hscPatternCount(data);
  return {
    formatId: HSC_FORMAT_ID,
    patternDataFileOffset: HSC_PATTERNS_AT,
    bytesPerCell: 2,
    rowsPerPattern: HSC_ROWS,
    numChannels: HSC_VOICES,
    numPatterns: stored,
    moduleSize: data.length,
    // effectPatches always answers for the whole cell (noteUnchanged), so no writer comes here.
    encodeCell: () => { throw new Error('HSC-Tracker cells are written through effectPatches'); },
    getCellFileOffset: at,
    effectPatches: (p, r, ch, cell) => {
      const outside = p >= HSC_MAX_PATTERNS ? `HSC-Tracker holds ${HSC_MAX_PATTERNS} patterns`
        : r >= HSC_ROWS ? `a pattern of HSC-Tracker has ${HSC_ROWS} rows` : ch >= HSC_VOICES ? `HSC-Tracker has ${HSC_VOICES} voices` : null;
      const blank = !cell.note && !cell.instrument && !cell.volume && !joEffectsOf(cell).length;
      const edit = outside ? (blank ? { patches: [], refusal: null } : refuse(outside)) : editOf(at(p, r, ch), p < stored ? data[at(p, r, ch)] : 0, cell);
      return { ...edit, noteUnchanged: true };
    },
    playTranspose: () => 0,
    onlyEffect: HSC_EFFECT,
    instrumentRows: true,
  };
}

export interface HscGrid {
  patterns: Pattern[];
  layout: UADEPatternLayout;
  positions: number[];
  /** Instruments up to the last one that is used or not blank; each voice starts with the one of its own number. */
  instrumentCount: number;
}

export function hscGrid(data: Uint8Array, filename: string): HscGrid | null {
  if (!isHscFile(data, filename)) return null;
  const count = hscPatternCount(data);
  let instrumentCount = HSC_VOICES;
  for (let i = HSC_VOICES; i < INSTRUMENTS; i++) if (data.subarray(i * INSTRUMENT_BYTES, (i + 1) * INSTRUMENT_BYTES).some((b) => b)) instrumentCount = i + 1;
  const cells = Array.from({ length: count }, (_, p) => Array.from({ length: HSC_VOICES }, (__, ch) => Array.from({ length: HSC_ROWS }, (___, r) => {
    const at = HSC_PATTERNS_AT + p * HSC_PATTERN_BYTES + (r * HSC_VOICES + ch) * 2;
    const cell = cellOf(data[at], data[at + 1]);
    instrumentCount = Math.max(instrumentCount, Math.min(INSTRUMENTS, cell.instrument));
    return cell;
  })));
  const importMetadata = (): Pattern['importMetadata'] => ({
    sourceFormat: 'AdPlug', sourceFile: filename, importedAt: new Date().toISOString(),
    originalChannelCount: HSC_VOICES, originalPatternCount: count, originalInstrumentCount: instrumentCount,
  });
  const patterns = cells.map((voices, p): Pattern => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: HSC_ROWS,
    channels: voices.map((rows, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null, rows,
    })),
    importMetadata: importMetadata(),
  }));
  const { positions } = hscOrder(data);
  return { patterns, layout: layoutOf(data), positions: positions.length ? positions : [0], instrumentCount };
}
