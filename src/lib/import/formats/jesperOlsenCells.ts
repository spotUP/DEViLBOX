/**
 * jesperOlsenCells.ts - what the Jesper Olsen grids (L/G: jesperOlsenGrid.ts, A2: jesperOlsenOldGrid.ts) share:
 * a grid cell is one stored row, every edit is a write over bytes that row already has, and an edit the row has
 * no byte for is refused with the reason. One stored row plays at several grid rows, so an edit is carried to
 * every grid cell that reads the same byte.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { JO_EFFECT_GLYPH } from './jesperOlsenEffectGlyphs';

/** The grid note of period index 48 is C-0; the table ends at index 94. */
const C0_INDEX = 48;
export const JO_LAST_INDEX = 94;
export const JO_NOTE_CUT = 254;
export const JO_NOTE_OFF = 97;
export const JO_ROWS_PER_PATTERN = 64;

export type JoEffect = [type: number, value: number];
export interface JoEdit { patches: Array<[number, number]>; refusal: string | null }
/** One effect a row stores: the byte `at` holds `value`. `fixed`: why another value cannot be written. */
export interface JoStoredEffect { fx: number; at: number; value: number; fixed?: string }

const SLOTS = [
  ['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'],
  ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8'],
] as const satisfies ReadonlyArray<readonly [keyof TrackerCell, keyof TrackerCell]>;

export function joEmptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

export function joSetEffects(cell: TrackerCell, effects: JoEffect[]): void {
  if (effects.length > SLOTS.length) throw new Error(`Jesper Olsen: a row with ${effects.length} effects`);
  effects.forEach(([type, value], i) => { cell[SLOTS[i][0]] = type; cell[SLOTS[i][1]] = value; });
}

export function joEffectsOf(cell: TrackerCell): JoEffect[] {
  return SLOTS.map(([t, v]): JoEffect => [cell[t] ?? 0, cell[v] ?? 0]).filter(([t, v]) => t !== 0 || v !== 0);
}

/** The note value a stored note byte is typed as; 0 when the grid has no name for it (the N effect shows the byte). */
export function joTypedNote(index: number): number {
  return index > JO_LAST_INDEX ? 0 : pitchToNoteValue(index - C0_INDEX + 1);
}

/** The stored note byte of a grid note, or null when the cell has no pitched note. */
export function joIndexOf(note: number): number | null {
  const pitch = isPitchedNote(note) ? noteValueToPitch(note) : null;
  return pitch === null ? null : pitch - 1 + C0_INDEX;
}

/** Why a note byte cannot be stored where `transposes` are added to it, or null. */
export function joNoteRefusal(index: number, transposes: Iterable<number>): string | null {
  for (const t of [0, ...transposes]) {
    const played = (index + t) & 0x7f;
    if (index + t < 0 || played > JO_LAST_INDEX) return 'the player has no pitch for this note where the row is played';
  }
  return null;
}

/** The value bytes of `stored` as the cell's effects now say; the list of commands itself cannot change. */
export function joEffectEdit(stored: JoStoredEffect[], shown: JoEffect[]): JoEdit {
  const patches: Array<[number, number]> = [];
  if (shown.length !== stored.length || shown.some(([t], i) => t !== stored[i].fx)) {
    const list = stored.map((s) => JO_EFFECT_GLYPH[s.fx]).join(' ');
    return { patches, refusal: list ? `this row stores the effects ${list} and has no room for others; only their values can change` : 'this row stores no effect and has no room for one' };
  }
  for (let i = 0; i < stored.length; i++) {
    const { at, value, fixed } = stored[i];
    const next = shown[i][1];
    if (next === value) continue;
    if (fixed) return { patches: [], refusal: fixed };
    if (next < 0 || next > 0xff) return { patches: [], refusal: 'an effect value is one byte' };
    patches.push([at, next]);
  }
  return { patches, refusal: null };
}

/** The instrument number byte or word of a row, if it stores one; the caller turns the number into bytes. */
export function joInstrumentRefusal(shown: number, stored: number, playable: (instrument: number) => boolean): string | null {
  if (shown === stored) return null;
  if (stored === 0) return 'this row stores no instrument and has no room for one';
  if (shown === 0) return 'this row stores an instrument; it can be changed, not removed';
  return playable(shown) ? null : `the song has no instrument ${shown}`;
}

export interface JoGridCodec<R> {
  /** Layout format id when another format uses these cells (Quartet ST). */
  formatId?: string;
  /** Grid channels, 4 when not given (Creative Music File has 9 or 11). */
  numChannels?: number;
  numPatterns: number;
  moduleSize: number;
  /** The stored row a grid row (counted from the song start) of a voice reads. */
  rowAt: (gridRow: number, channel: number) => R | undefined;
  gridRows: number;
  /** File offset of the row's note word. */
  noteAt: (row: R) => number;
  /** Every byte a cell of this row can write. */
  bytesOf: (row: R) => number[];
  /** The row as it reads with other bytes in the module. */
  withBytes: (row: R, bytes: ReadonlyMap<number, number>) => R;
  cell: (row: R) => TrackerCell;
  edit: (row: R, cell: TrackerCell) => JoEdit;
  /** Added by the player to the typed note, signed. */
  transpose: (row: R) => number;
}

const NO_ROW = 'the voice holds the row above here; the song stores no byte for this place';
const isEmpty = (c: TrackerCell) => !c.note && !c.instrument && !c.volume && joEffectsOf(c).length === 0;

export function joLayout<R>(codec: JoGridCodec<R>): UADEPatternLayout {
  const numChannels = codec.numChannels ?? 4;
  const at = (p: number, r: number, ch: number) => codec.rowAt(p * JO_ROWS_PER_PATTERN + r, ch);
  const readers = new Map<number, Array<{ pattern: number; row: number; channel: number }>>();
  for (let g = 0; g < codec.gridRows; g++) for (let channel = 0; channel < numChannels; channel++) {
    const stored = codec.rowAt(g, channel);
    if (!stored) continue;
    for (const o of codec.bytesOf(stored)) {
      const list = readers.get(o) ?? [];
      list.push({ pattern: Math.floor(g / JO_ROWS_PER_PATTERN), row: g % JO_ROWS_PER_PATTERN, channel });
      readers.set(o, list);
    }
  }
  const edit = (p: number, r: number, ch: number, cell: TrackerCell): JoEdit => {
    const stored = at(p, r, ch);
    if (!stored) return { patches: [], refusal: isEmpty(cell) ? null : NO_ROW };
    if (cell.volume) return { patches: [], refusal: 'the format has no volume column' };
    return codec.edit(stored, cell);
  };
  return {
    formatId: codec.formatId ?? 'jesperOlsen',
    patternDataFileOffset: 0,
    bytesPerCell: 2,
    rowsPerPattern: JO_ROWS_PER_PATTERN,
    numChannels,
    numPatterns: codec.numPatterns,
    moduleSize: codec.moduleSize,
    // effectPatches always answers for the whole cell (noteUnchanged), so no writer comes here.
    encodeCell: () => { throw new Error('Jesper Olsen cells are written through effectPatches'); },
    getCellFileOffset: (p, r, ch) => { const row = at(p, r, ch); return row ? codec.noteAt(row) : -1; },
    effectPatches: (p, r, ch, cell) => ({ ...edit(p, r, ch, cell), noteUnchanged: true }),
    playTranspose: (p, r, ch) => { const row = at(p, r, ch); return row ? codec.transpose(row) : 0; },
    propagateSharedCells: true,
    sharedCells: (pattern, row, channel, before, after, patterns) => {
      const next = edit(pattern, row, channel, after);
      if (next.refusal) return [];
      const was = new Map(edit(pattern, row, channel, before).patches), now = new Map(next.patches);
      const changed = [...new Set([...was.keys(), ...now.keys()])].filter((o) => was.get(o) !== now.get(o));
      const places = new Map(changed.flatMap((o) => readers.get(o) ?? []).map((q) => [`${q.pattern}:${q.row}:${q.channel}`, q]));
      places.delete(`${pattern}:${row}:${channel}`);
      const out: Array<{ pattern: number; row: number; channel: number; values: Partial<TrackerCell> }> = [];
      for (const q of places.values()) {
        const cell = patterns[q.pattern]?.channels[q.channel]?.rows[q.row];
        const stored = at(q.pattern, q.row, q.channel);
        if (!cell || !stored) continue;
        const bytes = new Map(codec.edit(stored, cell).patches);
        for (const o of changed) { const v = now.get(o); if (v === undefined) bytes.delete(o); else bytes.set(o, v); }
        const want: Record<string, unknown> = { ...codec.cell(codec.withBytes(stored, bytes)) }, old: Record<string, unknown> = { ...cell };
        const values: Record<string, unknown> = {};
        for (const k of ['note', 'instrument', 'period', ...SLOTS.flat()]) if ((want[k] ?? 0) !== (old[k] ?? 0)) values[k] = want[k] ?? 0;
        if (Object.keys(values).length > 0) out.push({ ...q, values: values as Partial<TrackerCell> });
      }
      return out;
    },
  };
}

/** The grid patterns: `gridRows` rows cut every 64. */
export function joPatterns(gridRows: number, cellAt: (gridRow: number, channel: number) => TrackerCell, meta: Pattern['importMetadata']): Pattern[] {
  return Array.from({ length: Math.ceil(gridRows / JO_ROWS_PER_PATTERN) }, (_, p) => {
    const first = p * JO_ROWS_PER_PATTERN;
    const length = Math.min(JO_ROWS_PER_PATTERN, gridRows - first);
    return {
      id: `pattern-${p}`, name: `Rows ${first}-${first + length - 1}`, length,
      channels: [0, 1, 2, 3].map((ch) => {
        const rows = Array.from({ length }, (_, r) => cellAt(first + r, ch));
        const effectCols = Math.max(2, ...rows.map((c) => joEffectsOf(c).length));
        return {
          id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false,
          solo: false, collapsed: false, volume: 100,
          pan: ch === 0 || ch === 3 ? -50 : 50,
          instrumentId: null, color: null, rows,
          ...(effectCols > 2 ? { channelMeta: { importedFromMOD: false, effectCols } } : {}),
        };
      }),
      importMetadata: meta,
    };
  });
}
