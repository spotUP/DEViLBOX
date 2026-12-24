/**
 * Main-thread / node 8 Voices module (voices8-wasm build, public/voices8/Voices8Edit.js): the
 * song is read by the C++ loader (voices8.cpp); this file only copies numbers out.
 */
import type { TrackerCell } from '@/types';
import { importFile, singleLoad } from '@engine/audio/loadOnce';
import { V8_FX_BASE } from '@/lib/import/formats/voices8EffectGlyphs';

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
  _voices8_grid_sample_pcm(i: number, out: number): void;
  _voices8_grid_set_sample(i: number, name: number, pcm: number, len: number): number;
  _voices8_grid_save(): number;
  _voices8_grid_saved(): number;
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

const mod = singleLoad<Voices8EditModule>();

/** The module; `create` (tests, node) overrides the browser load from public/voices8. */
export function voices8EditModule(create?: CreateVoices8Edit): Promise<Voices8EditModule> {
  if (create) return create();
  return mod(() => importFile<{ default: CreateVoices8Edit }>(`${import.meta.env.BASE_URL}voices8/Voices8Edit.js`).then((m) => m.default()));
}

export interface Voices8Grid {
  speed: number;
  order: number[];
  patterns: TrackerCell[][][];
  /** Every slot: stored name, length and the sample as 8-bit signed PCM (C++ voices8_grid_sample_pcm). */
  samples: { name: string; length: number; pcm: Int8Array }[];
}

function openGrid(m: Voices8EditModule, bytes: Uint8Array): void {
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const ok = m._voices8_grid_open(ptr, bytes.length);
  m._free(ptr);
  if (!ok) throw new Error('8 Voices song does not open');
}

/** Speed, order list, every pattern (0..highest in the 128-entry order table) and sample names. */
export async function voices8Grid(bytes: Uint8Array, create?: CreateVoices8Edit): Promise<Voices8Grid> {
  const m = await voices8EditModule(create);
  openGrid(m, bytes);
  const order = Array.from({ length: m._voices8_grid_order_length() }, (_, k) => m._voices8_grid_order(k));
  const patterns = Array.from({ length: m._voices8_grid_patterns() }, (_, p) => {
    const base = m._voices8_grid_pattern(p) >> 2;
    const h = m.HEAP32;
    return Array.from({ length: VOICES8_ROWS }, (_, r) => Array.from({ length: VOICES8_CHANNELS }, (_, c) => {
      const o = base + (r * VOICES8_CHANNELS + c) * CELL_INTS;
      return { note: h[o], instrument: h[o + 1], volume: h[o + 2], effTyp: h[o + 3] && V8_FX_BASE + h[o + 3], eff: h[o + 4], effTyp2: h[o + 5], eff2: h[o + 6] };
    }));
  });
  const samples = Array.from({ length: VOICES8_SLOTS }, (_, i) => {
    const length = m._voices8_grid_sample_length(i);
    const out = m._malloc(Math.max(1, length));
    m._voices8_grid_sample_pcm(i, out);
    const pcm = new Int8Array(m.HEAPU8.slice(out, out + length).buffer);
    m._free(out);
    return { name: m.UTF8ToString(m._voices8_grid_sample_name(i)).trim(), length, pcm };
  });
  const grid = { speed: m._voices8_grid_speed(), order, patterns, samples };
  m._voices8_grid_close();
  return grid;
}

/** File offset of the 4-byte cell (C++ voices8_cell_offset); -1 out of range. */
export function voices8CellOffset(m: Voices8EditModule, pattern: number, row: number, channel: number): number {
  return m._voices8_cell_offset(pattern, row, channel);
}

/** A grid cell encoded to its 4 stored bytes by C++ (voices8_encode_cell). A bare letter id (effect picker) is kept too. */
export function voices8EncodeCell(m: Voices8EditModule, cell: TrackerCell): Uint8Array {
  const ptr = m._malloc(4);
  const effTyp = cell.effTyp >= V8_FX_BASE ? cell.effTyp - V8_FX_BASE : cell.effTyp;
  m._voices8_encode_cell(cell.note, cell.instrument, effTyp, cell.eff, ptr);
  const out = m.HEAPU8.slice(ptr, ptr + 4);
  m._free(ptr);
  return out;
}

/**
 * The song file with each slot's name and sample written in by C++ (voices8_grid_set_sample,
 * voices8_grid_save). `bytes` itself when no slot differs, so an unedited song stays byte-exact.
 */
export function voices8WithSamples(
  m: Voices8EditModule, bytes: Uint8Array, slots: readonly { slot: number; name: string; pcm: Int8Array }[],
): Uint8Array {
  openGrid(m, bytes);
  let changed = 0;
  for (const s of slots) {
    const name = new TextEncoder().encode(s.name.slice(0, 20));
    const np = m._malloc(name.length + 1);
    m.HEAPU8.set(name, np);
    m.HEAPU8[np + name.length] = 0;
    const pp = m._malloc(Math.max(1, s.pcm.length));
    m.HEAPU8.set(new Uint8Array(s.pcm.buffer, s.pcm.byteOffset, s.pcm.length), pp);
    changed += m._voices8_grid_set_sample(s.slot, np, pp, s.pcm.length);
    m._free(np);
    m._free(pp);
  }
  let out = bytes;
  if (changed > 0) {
    const size = m._voices8_grid_save();
    const at = m._voices8_grid_saved();
    out = m.HEAPU8.slice(at, at + size);
  }
  m._voices8_grid_close();
  return out;
}
