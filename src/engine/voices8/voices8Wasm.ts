/**
 * Main-thread / node 8 Voices module (voices8-wasm build, public/voices8/Voices8Edit.js): the
 * song is read by the C++ loader (voices8.cpp); this file only copies numbers out.
 */
import type { TrackerCell } from '@/types';

export interface Voices8EditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _voices8_grid_open(ptr: number, size: number): number;
  _voices8_grid_speed(): number;
  _voices8_grid_order_length(): number;
  _voices8_grid_order(k: number): number;
  _voices8_grid_patterns(): number;
  _voices8_grid_sample_length(i: number): number;
  _voices8_grid_sample_name(i: number): number;
  _voices8_grid_pattern(p: number): number;
  _voices8_grid_close(): void;
  _voices8_cell_offset(p: number, r: number, c: number): number;
  _voices8_encode_cell(note: number, instrument: number, effTyp: number, eff: number, out: number): void;
  _voices8_open(ptr: number, size: number, rate: number): number;
  _voices8_error(): number;
  _voices8_duration_ms(): number;
  _voices8_position(): number;
  _voices8_render(ptr: number, frames: number): number;
  _voices8_close(): void;
  UTF8ToString(p: number): string;
}
export type CreateVoices8Edit = (opts?: { locateFile?: (f: string) => string }) => Promise<Voices8EditModule>;

export const VOICES8_ROWS = 64;
export const VOICES8_CHANNELS = 8;
export const VOICES8_SLOTS = 36;
const CELL_INTS = 7;

let mod: Promise<Voices8EditModule> | null = null;

/** The module; `create` (tests, node) overrides the browser load from public/voices8. */
export function voices8EditModule(create?: CreateVoices8Edit): Promise<Voices8EditModule> {
  if (create) return create();
  mod ??= import(/* @vite-ignore */ `${import.meta.env.BASE_URL}voices8/Voices8Edit.js`)
    .then((m: { default: CreateVoices8Edit }) => m.default());
  return mod;
}

export interface Voices8Grid {
  speed: number;
  order: number[];
  patterns: TrackerCell[][][];
  samples: { name: string; length: number }[];
}

/** Speed, order list, every pattern (0..highest in the 128-entry order table) and sample names. */
export async function voices8Grid(bytes: Uint8Array, create?: CreateVoices8Edit): Promise<Voices8Grid> {
  const m = await voices8EditModule(create);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const ok = m._voices8_grid_open(ptr, bytes.length);
  m._free(ptr);
  if (!ok) throw new Error('8 Voices song does not open');
  const order = Array.from({ length: m._voices8_grid_order_length() }, (_, k) => m._voices8_grid_order(k));
  const patterns = Array.from({ length: m._voices8_grid_patterns() }, (_, p) => {
    const base = m._voices8_grid_pattern(p) >> 2;
    const h = m.HEAP32;
    return Array.from({ length: VOICES8_ROWS }, (_, r) => Array.from({ length: VOICES8_CHANNELS }, (_, c) => {
      const o = base + (r * VOICES8_CHANNELS + c) * CELL_INTS;
      return { note: h[o], instrument: h[o + 1], volume: h[o + 2], effTyp: h[o + 3], eff: h[o + 4], effTyp2: h[o + 5], eff2: h[o + 6] };
    }));
  });
  const samples = Array.from({ length: VOICES8_SLOTS }, (_, i) => ({
    name: m.UTF8ToString(m._voices8_grid_sample_name(i)).trim(),
    length: m._voices8_grid_sample_length(i),
  }));
  const grid = { speed: m._voices8_grid_speed(), order, patterns, samples };
  m._voices8_grid_close();
  return grid;
}

/** File offset of the 4-byte cell (C++ voices8_cell_offset); -1 out of range. */
export function voices8CellOffset(m: Voices8EditModule, pattern: number, row: number, channel: number): number {
  return m._voices8_cell_offset(pattern, row, channel);
}

/** A grid cell encoded to its 4 stored bytes by C++ (voices8_encode_cell). */
export function voices8EncodeCell(m: Voices8EditModule, cell: TrackerCell): Uint8Array {
  const ptr = m._malloc(4);
  m._voices8_encode_cell(cell.note, cell.instrument, cell.effTyp, cell.eff, ptr);
  const out = m.HEAPU8.slice(ptr, ptr + 4);
  m._free(ptr);
  return out;
}
