/**
 * Main-thread Psycle editor module (cpsycle-wasm build, public/cpsycle/CpsycleEdit.js): the vendored
 * cpsycle loader opens the song and its beerz77 unpacker decodes the PATD grids in C (cpsycle_grid.c);
 * the same module re-packs edited cells into the .psy file. This file only copies numbers in and out.
 */
import type { TrackerCell } from '@/types';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface CpsycleEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _cps_grid_open(ptr: number, size: number): number;
  _cps_grid_close(): void;
  _cps_grid_channels(): number;
  _cps_grid_order_length(): number;
  _cps_grid_order(k: number): number;
  _cps_grid_pattern_count(): number;
  _cps_grid_pattern_rows(p: number): number;
  _cps_grid_pattern(p: number): number;
  _cps_edit_set(p: number, row: number, ch: number, note: number, ins: number, cmd: number, param: number, special: number, aux: number): number;
  _cps_edit_key(note: number, ins: number): number;
  _cps_edit_save(): number;
  _cps_edit_saved_ptr(): number;
  _cps_rowlog_enable(on: number): void;
  _cps_rowlog_count(): number;
  _cps_rowlog_record_size(): number;
  _cps_rowlog_ptr(): number;
  _cpsycle_init(ptr: number, size: number): number;
  _cpsycle_render(buf: number, frames: number): number;
  _cpsycle_stop(): void;
  _cpsycle_set_sample_rate(rate: number): void;
  _cpsycle_get_bpm(): number;
  _cpsycle_get_tick_share(): number;
  _cpsycle_get_lines_per_beat(): number;
}
export type CreateCpsycleEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<CpsycleEditModule>;

/** Ints per grid cell in cpsycle_grid.c: tracker note, machine + 1, sampler instrument byte, command, parameter,
 * note byte of a tweak or MIDI row, its instrument byte. */
const CELL_INTS = 7;

const mod = singleLoad<CpsycleEditModule>();

/** The module; `create` overrides the load. Node (tests, CLI tools) loads it from public/cpsycle on disk. */
export function cpsycleEditModule(create?: CreateCpsycleEdit): Promise<CpsycleEditModule> {
  if (create) return create();
  return mod(() => {
    // a browser worker has no window either: only a real node process (or vitest, which clears process.versions) loads from disk
    const node = !!import.meta.env.VITEST || (typeof process !== 'undefined' && !!process.versions?.node);
    const dir = node ? `${process.cwd()}/public/cpsycle/` : `${import.meta.env.BASE_URL}cpsycle/`;
    return importFile<{ default: CreateCpsycleEdit }>(`${node ? 'file://' : ''}${dir}CpsycleEdit.js`)
      .then((m) => m.default(node ? { locateFile: (f) => dir + f } : undefined));
  });
}

export interface CpsycleGrid {
  channels: number;
  /** grid pattern per song position */
  order: number[];
  /** per pattern: rows x channels, row-major */
  patterns: TrackerCell[][][];
}

function openGrid(m: CpsycleEditModule, bytes: Uint8Array): void {
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const rc = m._cps_grid_open(ptr, bytes.length);
  m._free(ptr);
  if (rc !== 0) throw new Error(`Psycle song does not open in the cpsycle loader (${rc})`);
}

/** `tickShare`: the part of a tempo command the song's extra ticks per beat leave (`bpm` has it applied); absent without them. */
export interface CpsycleTempo { bpm: number; linesPerBeat: number; tickShare?: number }

/** The tempo cpsycle's sequencer starts the song at, PSY2 songs included. */
export async function cpsycleTempo(bytes: Uint8Array): Promise<CpsycleTempo> {
  const m = await cpsycleEditModule();
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const rc = m._cpsycle_init(ptr, bytes.length);
  m._free(ptr);
  if (rc !== 0) throw new Error(`Psycle song does not open in the cpsycle loader (${rc})`);
  try {
    const tickShare = m._cpsycle_get_tick_share();
    return { bpm: m._cpsycle_get_bpm(), linesPerBeat: m._cpsycle_get_lines_per_beat(), ...(tickShare !== 1 && { tickShare }) };
  } finally {
    m._cpsycle_stop();
  }
}

/** The song's grid as cpsycle unpacks it (cpsycle_grid.c); patterns are indexed by Psycle pattern number. */
export async function cpsycleGrid(bytes: Uint8Array, create?: CreateCpsycleEdit): Promise<CpsycleGrid> {
  const m = await cpsycleEditModule(create);
  openGrid(m, bytes);
  try {
    const channels = m._cps_grid_channels();
    const order = Array.from({ length: m._cps_grid_order_length() }, (_, k) => m._cps_grid_order(k));
    const patterns = Array.from({ length: m._cps_grid_pattern_count() }, (_, p) => {
      const rows = m._cps_grid_pattern_rows(p);
      const base = m._cps_grid_pattern(p) >> 2;
      const h = m.HEAP32;
      return Array.from({ length: rows }, (_, r) => Array.from({ length: channels }, (_, c): TrackerCell => {
        const o = base + (r * channels + c) * CELL_INTS;
        // shortcut: a note's sampler instrument byte is not shown and stays in the file on save; show it when the grid has a column for it
        return { note: h[o], instrument: h[o + 1], volume: 0, effTyp: h[o + 3], eff: h[o + 4], effTyp2: h[o + 5], eff2: h[o + 6] };
      }));
    });
    return { channels, order, patterns };
  } finally {
    m._cps_grid_close();
  }
}

/** The effect fields may be missing: a missing one keeps the file's byte. */
interface PsycleCell { note: number; instrument: number; effTyp?: number; eff?: number; effTyp2?: number; eff2?: number }

/** The .psy file with every grid cell's note, machine and commands written back; unchanged cells keep their bytes. */
export async function cpsycleEdited(
  bytes: Uint8Array,
  patterns: ReadonlyArray<{ channels: ReadonlyArray<{ rows: ReadonlyArray<PsycleCell> }> }>,
  create?: CreateCpsycleEdit,
): Promise<{ data: Uint8Array; warnings: string[] }> {
  const m = await cpsycleEditModule(create);
  openGrid(m, bytes);
  try {
    const warnings: string[] = [];
    patterns.forEach((pat, p) => pat.channels.forEach((chan, ch) => chan.rows.forEach((cell, r) => {
      const rc = m._cps_edit_set(p, r, ch, cell.note, cell.instrument, cell.effTyp ?? -1, cell.eff ?? -1, cell.effTyp2 ?? -1, cell.eff2 ?? -1);
      if (rc === -2) warnings.push(`Pattern ${p} row ${r} channel ${ch + 1}: note ${cell.note} has no Psycle encoding, kept as loaded`);
      if (rc === -3) warnings.push(`Pattern ${p} row ${r} channel ${ch + 1}: the second command is not saved, Psycle holds one (79 to FE) only on a row without a note`);
    })));
    const size = m._cps_edit_save();
    if (size < 0) throw new Error(`Psycle save failed (${size})`);
    const ptr = m._cps_edit_saved_ptr();
    return { data: m.HEAPU8.slice(ptr, ptr + size), warnings };
  } finally {
    m._cps_grid_close();
  }
}

/** The .psy file with one note left in it, for a key; or why there is none (the negative codes of cps_edit_key). */
export async function cpsycleKeyCopy(bytes: Uint8Array, instrument: number, note: number): Promise<Uint8Array | number> {
  const m = await cpsycleEditModule();
  openGrid(m, bytes);
  try {
    const failed = m._cps_edit_key(note, instrument);
    if (failed) return failed;
    const size = m._cps_edit_save();
    if (size < 0) throw new Error(`Psycle save failed (${size})`);
    const ptr = m._cps_edit_saved_ptr();
    return m.HEAPU8.slice(ptr, ptr + size);
  } finally {
    m._cps_grid_close();
  }
}
