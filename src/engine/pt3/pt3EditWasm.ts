/**
 * Main-thread PT3 module (pt3-wasm build, public/pt3/Pt3Edit.js): the grid decode, the note mapping and the
 * .ay wrapper (real S.V. Bulba player + the untouched module, played by the aylet engine) run in C++
 * (pt3_wasm.cpp). This file only copies numbers in and out.
 */
import type { TrackerCell } from '@/types';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface Pt3EditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _pt3_grid_open(ptr: number, size: number): number;
  _pt3_error(): number;
  _pt3_positions(): number;
  _pt3_position(k: number): number;
  _pt3_loop(): number;
  _pt3_speed(): number;
  _pt3_pattern_count(): number;
  _pt3_pattern_rows(p: number): number;
  _pt3_xm_note(n: number): number;
  _pt3_pattern(p: number): number;
  _pt3_grid_close(): void;
  _pt3_ay_build(ptr: number, size: number): number;
  _pt3_ay_size(): number;
  _pt3_ay_module_addr(): number;
  _pt3_sample_ticks(i: number): number;
  _pt3_sample_loop(i: number): number;
  _pt3_ornament_len(i: number): number;
  _pt3_ornament_loop(i: number): number;
  _pt3_apply(ptr: number, size: number, grid: number, gridLen: number): number;
  _pt3_key(ptr: number, size: number, sample: number, xmNote: number): number;
  _pt3_out_size(): number;
  _pt3_lossy(): number;
  UTF8ToString(p: number): string;
}
export type CreatePt3Edit = (opts?: { locateFile?: (f: string) => string }) => Promise<Pt3EditModule>;

const CELL_INTS = 11; // pt3_wasm.cpp kCellInts
const mod = singleLoad<Pt3EditModule>();

/** The module; `create` (tests, node) overrides the browser load from public/pt3. */
export function pt3EditModule(create?: CreatePt3Edit): Promise<Pt3EditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreatePt3Edit }>(`${import.meta.env.BASE_URL}pt3/Pt3Edit.js`).then((m) => m.default()));
}

export interface Pt3Grid {
  positions: number[];
  loop: number;
  speed: number;
  /** Pattern number -> rows x 3 cells. */
  patterns: Map<number, TrackerCell[][]>;
  /** Pattern number -> rows x 3 file offsets of the note byte (-1: no note on that line). */
  noteOffsets: Map<number, number[][]>;
  /** Pattern number -> rows x 3 file offsets of the byte that selects the sample (-1: the line sets none). */
  sampleOffsets: Map<number, number[][]>;
  /** Pattern number -> rows x 3 file offsets of the byte that selects the ornament (-1: the line sets none). */
  ornamentOffsets: Map<number, number[][]>;
  /** Samples the module defines: number (1..31), tick count, loop tick. */
  samples: { id: number; ticks: number; loop: number }[];
  /** ZXAYEMUL file the aylet engine plays. */
  ay: ArrayBuffer;
}

/** The file's position list, every pattern it names and the .ay wrapper, all from the C++ module. */
export async function pt3Grid(bytes: Uint8Array, create?: CreatePt3Edit): Promise<Pt3Grid> {
  const m = await pt3EditModule(create);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  try {
    if (!m._pt3_grid_open(ptr, bytes.length)) throw new Error(`PT3 song does not open: ${m.UTF8ToString(m._pt3_error())}`);
    const positions = Array.from({ length: m._pt3_positions() }, (_, k) => m._pt3_position(k));
    const patterns = new Map<number, TrackerCell[][]>();
    const noteOffsets = new Map<number, number[][]>();
    const sampleOffsets = new Map<number, number[][]>();
    const ornamentOffsets = new Map<number, number[][]>();
    for (const p of positions) {
      if (patterns.has(p)) continue;
      const base = m._pt3_pattern(p) >> 2;
      const h = m.HEAP32;
      const rows = m._pt3_pattern_rows(p);
      const at = (r: number, c: number) => base + (r * 3 + c) * CELL_INTS;
      patterns.set(p, Array.from({ length: rows }, (_, r) => Array.from({ length: 3 }, (_, c) => {
        const o = at(r, c);
        return { note: h[o], instrument: h[o + 1], volume: h[o + 2], effTyp: h[o + 3], eff: h[o + 4], effTyp2: h[o + 5], eff2: h[o + 6], ornament: h[o + 8] };
      })));
      noteOffsets.set(p, Array.from({ length: rows }, (_, r) => [0, 1, 2].map((c) => h[at(r, c) + 7])));
      sampleOffsets.set(p, Array.from({ length: rows }, (_, r) => [0, 1, 2].map((c) => h[at(r, c) + 9])));
      ornamentOffsets.set(p, Array.from({ length: rows }, (_, r) => [0, 1, 2].map((c) => h[at(r, c) + 10])));
    }
    const samples = Array.from({ length: 31 }, (_, k) => ({ id: k + 1, ticks: m._pt3_sample_ticks(k + 1), loop: m._pt3_sample_loop(k + 1) }))
      .filter((x) => x.ticks > 0);
    const ayPtr = m._pt3_ay_build(ptr, bytes.length);
    if (!ayPtr) throw new Error('PT3 song too big for the .ay wrapper');
    const ay = m.HEAPU8.slice(ayPtr, ayPtr + m._pt3_ay_size()).buffer;
    return { positions, loop: m._pt3_loop(), speed: m._pt3_speed(), patterns, noteOffsets, sampleOffsets, ornamentOffsets, samples, ay };
  } finally {
    m._free(ptr);
    m._pt3_grid_close();
  }
}

/** Editable fields of a grid cell, in the order pt3_apply reads them (pt3_wasm.cpp kGridInts). */
const gridInts = (c: TrackerCell | undefined): number[] =>
  [c?.note ?? 0, c?.instrument ?? 0, c?.volume ?? 0, c?.effTyp ?? 0, c?.eff ?? 0, c?.effTyp2 ?? 0, c?.eff2 ?? 0, c?.ornament ?? -1];

/**
 * The module with `patterns` (song pattern index -> rows x 3 cells) encoded into it (C++ pt3_apply): unchanged
 * channels keep their bytes, changed ones are re-encoded. `lossy` counts cells with no PT3 form; `moduleAddr` is
 * the Z80 address the .ay build loads the module at.
 */
export async function pt3Apply(file: Uint8Array, patterns: ReadonlyMap<number, readonly (readonly TrackerCell[])[]>, create?: CreatePt3Edit): Promise<{ bytes: Uint8Array; lossy: number; moduleAddr: number }> {
  const m = await pt3EditModule(create);
  const grid = [patterns.size];
  for (const [index, rows] of patterns) {
    grid.push(index, rows.length);
    for (const row of rows) for (let ch = 0; ch < 3; ch++) grid.push(...gridInts(row[ch]));
  }
  const ptr = m._malloc(file.length);
  const gp = m._malloc(grid.length * 4);
  m.HEAPU8.set(file, ptr);
  m.HEAP32.set(grid, gp >> 2);
  try {
    const out = m._pt3_apply(ptr, file.length, gp, grid.length);
    if (!out) throw new Error('PT3 song does not re-encode (module past 64 KB or not decodable)');
    return { bytes: m.HEAPU8.slice(out, out + m._pt3_out_size()), lossy: m._pt3_lossy(), moduleAddr: m._pt3_ay_module_addr() };
  } finally {
    m._free(ptr);
    m._free(gp);
  }
}

/** The module holding one long note for a key on `sample` (C++ pt3_key); null when it has no such sample or note. */
export async function pt3Key(file: Uint8Array, sample: number, xmNote: number, create?: CreatePt3Edit): Promise<Uint8Array | null> {
  const m = await pt3EditModule(create);
  const ptr = m._malloc(file.length);
  m.HEAPU8.set(file, ptr);
  try {
    const out = m._pt3_key(ptr, file.length, sample, xmNote);
    return out ? m.HEAPU8.slice(out, out + m._pt3_out_size()) : null;
  } finally {
    m._free(ptr);
  }
}

/** The ZXAYEMUL wrapper (Bulba player + `file`) the aylet engine plays a .pt3 song from. */
export async function pt3AyBuild(file: Uint8Array, create?: CreatePt3Edit): Promise<ArrayBuffer> {
  const m = await pt3EditModule(create);
  const ptr = m._malloc(file.length);
  m.HEAPU8.set(file, ptr);
  try {
    const ayPtr = m._pt3_ay_build(ptr, file.length);
    if (!ayPtr) throw new Error('PT3 song too big for the .ay wrapper');
    return m.HEAPU8.slice(ayPtr, ayPtr + m._pt3_ay_size()).buffer;
  } finally {
    m._free(ptr);
  }
}

/** True for a ProTracker 3 / Vortex Tracker II module. */
export function isPt3(bytes: Uint8Array): boolean {
  const h = String.fromCharCode(...bytes.subarray(0, 14));
  return h.startsWith('ProTracker 3') || h.startsWith('Vortex Tracker');
}
