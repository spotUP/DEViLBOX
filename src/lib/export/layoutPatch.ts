/**
 * The module of a format with a fixed cell layout and no exporter of its own: the loaded module with each edited grid cell's bytes
 * written where the layout says that cell lives (the in-place write the chip-RAM route and the engines' file-data routes make).
 *
 * One function for the three places that need it - the next play (editedModuleForPlay), Export (nativeExportRouter) and the
 * tests - so a layout format that reaches an engine reaches a file the same way. A cell the layout has no place for (-1: a row inside a
 * wait, past a track's end) is counted in `unplaced`, never written.
 */
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import { dlPlayAt, dlPlayRows } from '@/lib/import/formats/daveLoweTimeline';
import type { UADEPatternLayout, UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { getCellFileOffset, encodeVariableBlock, encodeStoredCell } from '@/engine/uade/UADEPatternEncoder';
import { editedCells } from '@/lib/song/gridBaseline';

export interface LayoutPatchResult {
  bytes: Uint8Array;
  /** Bytes that changed. */
  patched: number;
  /** Edited cells that the layout has no place for. */
  unplaced: Array<{ pattern: number; row: number; channel: number }>;
  /** Edited cells growCell could not put in, with its reason. */
  growRefused: Array<{ pattern: number; row: number; channel: number; reason: string }>;
}

export function patchModuleByLayout(source: ArrayBuffer | Uint8Array, layout: UADEPatternLayout, patterns: readonly Pattern[]): LayoutPatchResult {
  let buf: Uint8Array = new Uint8Array(source instanceof Uint8Array ? source : new Uint8Array(source)).slice();
  let unplaced: LayoutPatchResult['unplaced'] = [];
  const growRefused: LayoutPatchResult['growRefused'] = [];
  let patched = 0;
  for (const { pattern, row, channel, cell } of editedCells(patterns)) {
    const fx = layout.effectPatches?.(pattern, row, channel, cell);
    if (fx) for (const [at, val] of fx.patches) if (at >= 0 && at < buf.length && buf[at] !== val) { buf[at] = val; patched++; }
    if (fx?.noteUnchanged) continue;
    const offset = getCellFileOffset(layout, pattern, row, channel);
    if (offset < 0 || offset + layout.bytesPerCell > buf.length) {
      // Whatever was typed here is left out, a note or not (growCell below may still place it).
      if (cell.note || (!fx?.patches.length && !fx?.refusal && (cell.instrument || cell.effTyp || cell.eff || cell.effTyp2 || cell.eff2))) unplaced.push({ pattern, row, channel });
      continue;
    }
    const stored = layout.encodeOverStored ? buf.slice(offset, offset + layout.bytesPerCell) : undefined;
    const encoded = encodeStoredCell(layout, pattern, row, channel, cell, stored);
    if (!encoded) { unplaced.push({ pattern, row, channel }); continue; }
    // A typed note the encoder had to drop (the byte kept, no note in it): an insert can still place it.
    const dropped = layout.insertNote && stored && (cell.note ?? 0) !== 0 && encoded.every((v, i) => v === stored[i]) && layout.decodeCell?.(encoded).note !== cell.note;
    if (dropped) { unplaced.push({ pattern, row, channel }); continue; }
    for (let i = 0; i < encoded.length; i++) if (buf[offset + i] !== encoded[i]) { buf[offset + i] = encoded[i]; patched++; }
  }
  // Inserts go last: they copy the track, and the in-place edits above must already be in it.
  if (layout.insertNote) {
    const edited = new Map(editedCells(patterns).map((e) => [`${e.pattern}:${e.row}:${e.channel}`, e.cell]));
    for (let i = unplaced.length - 1; i >= 0; i--) {
      const u = unplaced[i];
      const cell = edited.get(`${u.pattern}:${u.row}:${u.channel}`)!;
      const grown = cell.note ? layout.insertNote(buf, u.pattern, u.row, u.channel, cell) : null;
      if (grown) { buf = grown; patched++; unplaced.splice(i, 1); }
    }
  }
  // A field the row has no bytes for (growCell): each insert moves what follows it, so the module is laid out again after every one.
  if (layout.growCell && layout.relayout) {
    let fresh = layout;
    for (const { pattern, row, channel, cell } of editedCells(patterns)) {
      const next = fresh.growCell!(buf, pattern, row, channel, cell);
      if (typeof next === 'string') {
        growRefused.push({ pattern, row, channel, reason: next });
        if (!cell.note) unplaced = unplaced.filter((u) => u.pattern !== pattern || u.row !== row || u.channel !== channel); // named with its reason
        continue;
      }
      if (next === buf) continue;
      buf = next; patched++;
      unplaced = unplaced.filter((u) => u.pattern !== pattern || u.row !== row || u.channel !== channel);
      fresh = fresh.relayout?.(buf) ?? fresh;
    }
    // A cell still unplaced may now have a place: another position of a shared track grew the word this row is (StoneTracker
    // track played at several positions). Write it there as the in-place pass does; a row still without bytes stays unplaced.
    if (fresh !== layout && unplaced.length > 0) {
      const edited = new Map(editedCells(patterns).map((e) => [`${e.pattern}:${e.row}:${e.channel}`, e.cell]));
      unplaced = unplaced.filter(({ pattern, row, channel }) => {
        const cell = edited.get(`${pattern}:${row}:${channel}`);
        const offset = cell ? getCellFileOffset(fresh, pattern, row, channel) : -1;
        if (!cell || offset < 0 || offset + fresh.bytesPerCell > buf.length) return true;
        const encoded = encodeStoredCell(fresh, pattern, row, channel, cell, fresh.encodeOverStored ? buf.slice(offset, offset + fresh.bytesPerCell) : undefined);
        if (!encoded) return true;
        for (let i = 0; i < encoded.length; i++) if (buf[offset + i] !== encoded[i]) { buf[offset + i] = encoded[i]; patched++; }
        return false;
      });
    }
  }
  return { bytes: buf, patched, unplaced, growRefused };
}

/**
 * A format of variable-length packed blocks and no exporter that carries the edit: each block an edited cell belongs to is
 * re-encoded (the raw carrier when the block is unedited) and written over its slot, the bytes behind it zero-filled. A block that
 * no longer fits its slot is refused (`refused`), as growing a block needs the format's pointers moved, which only the format's
 * own exporter knows (G5). The one writer for the next play (editedModuleForPlay) and the live chip-RAM route (liveModuleEdits).
 */
export interface VariableLayoutPatchResult {
  /** Edited channels whose block the encoder cannot write from the grid, or that have no block: their edits are left out. */
  unwritten: Array<{ pattern: number; channel: number }>;
  bytes: Uint8Array;
  patched: number;
  /** `fp`: the block; `bytes`: its encoding, for an exporter that moves a grown block. */
  refused: Array<{ pattern: number; channel: number; encoded: number; slot: number; fp: number; bytes: Uint8Array }>;
}

export function patchModuleByVariableLayout(source: ArrayBuffer | Uint8Array, layout: UADEVariablePatternLayout, patterns: readonly Pattern[]): VariableLayoutPatchResult {
  const buf = new Uint8Array(source instanceof Uint8Array ? source : new Uint8Array(source)).slice();
  // each edited block once: its file pattern, the grid rows it re-encodes from, and a cell that names it
  const blocks = new Map<number, { rows: TrackerCell[]; pattern: number; channel: number }>();
  const unwritten: VariableLayoutPatchResult['unwritten'] = [];
  const tl = layout.sectionTimeline;
  for (const { pattern, row, channel } of editedCells(patterns)) {
    if (tl) {
      // shared tick timeline (Dave Lowe): the cell's section play, whichever pattern slices it spans
      const pi = dlPlayAt(tl, pattern, row, channel);
      const fp = pi < 0 ? -1 : tl.plays[channel][pi].fp;
      // shortcut: two plays of one section edited differently keep the first; per-play copies would need a new section
      if (fp >= 0 && !blocks.has(fp)) blocks.set(fp, { rows: dlPlayRows(tl, patterns, channel, pi), pattern, channel });
      continue;
    }
    const fp = layout.trackMap[pattern]?.[channel];
    if (fp == null || fp < 0) { if (!unwritten.some((u) => u.pattern === pattern && u.channel === channel)) unwritten.push({ pattern, channel }); continue; }
    if (blocks.has(fp)) continue;
    blocks.set(fp, { rows: patterns[pattern].channels[channel].rows, pattern, channel });
  }
  const refused: VariableLayoutPatchResult['refused'] = [];
  let patched = 0;
  for (const [fp, { rows, pattern, channel }] of blocks) {
    const addr = layout.filePatternAddrs[fp];
    const size = layout.filePatternSizes[fp];
    if (addr == null || size == null || addr + size > buf.length) { unwritten.push({ pattern, channel }); continue; }
    if (layout.encoder.canEncode && !layout.encoder.canEncode(rows)) { unwritten.push({ pattern, channel }); continue; }
    const encoded = encodeVariableBlock(layout, fp, rows, channel);
    // An encoder of stored command bytes finds none in a display grid: nothing was packed, so the block is not blanked.
    if (encoded.length === 0) { unwritten.push({ pattern, channel }); continue; }
    if (encoded.length > size) {
      refused.push({ pattern, channel, encoded: encoded.length, slot: size, fp, bytes: encoded });
      continue;
    }
    const padded = new Uint8Array(size);
    padded.set(encoded);
    for (let i = 0; i < size; i++) if (buf[addr + i] !== padded[i]) { buf[addr + i] = padded[i]; patched++; }
  }
  return { bytes: buf, patched, refused, unwritten };
}

/**
 * The position note transpose a from-scratch writer stores for one (pattern, channel): typed grids keep it in the layout's
 * playTranspose, never in the cells (docs/FORMAT_TYPED_NOTE_GRID.md). Rows a cell effect switches it off for report 0, so the
 * first non-zero row stands for the whole position. A layout of another format (a converted song) gives 0.
 */
export function positionNoteTranspose(layout: UADEPatternLayout | UADEVariablePatternLayout | undefined, formatId: string, pattern: number, channel: number, rows = 64): number {
  if (layout?.formatId !== formatId || !layout.playTranspose) return 0;
  for (let row = 0; row < rows; row++) {
    const t = layout.playTranspose(pattern, row, channel);
    if (t !== 0) return t;
  }
  return 0;
}

/**
 * The instrument edits of a loaded module, written over the instrument headers in `bytes`. `loaded` is that module parsed again: it
 * says where each instrument number's header lies (uadeChipRam.instrBase, a file offset in formats that load at address 0).
 * `write` puts the editable fields into a copy of the header, false when the instrument does not fit it. Only bytes that differ from
 * `source` are written. Returns the numbers of the instruments that have no place in the module (`lost`), and those that share an
 * earlier instrument's header but no longer equal it, with the header they need (`split`).
 */
export function patchInstrumentHeaders(
  bytes: Uint8Array, source: Uint8Array, instruments: readonly InstrumentConfig[], loaded: readonly InstrumentConfig[],
  headerSize: number, write: (header: Uint8Array, instrument: InstrumentConfig) => boolean,
): { lost: number[]; split: Array<{ id: number; header: Uint8Array }> } {
  const bases = new Map(loaded.map((i) => [i.id, i.uadeChipRam?.instrBase]));
  const written = new Map<number, Uint8Array>();
  const lost: number[] = [];
  const split: Array<{ id: number; header: Uint8Array }> = [];
  for (const instrument of instruments) {
    const base = bases.get(instrument.id);
    const header = base === undefined ? new Uint8Array(0) : source.slice(base, base + headerSize);
    if (base === undefined || !write(header, instrument)) { lost.push(instrument.id); continue; }
    const first = written.get(base);
    if (first) {
      if (header.some((v, i) => v !== first[i])) split.push({ id: instrument.id, header });
      continue;
    }
    written.set(base, header);
    header.forEach((v, i) => { if (v !== source[base + i]) bytes[base + i] = v; });
  }
  return { lost, split };
}
