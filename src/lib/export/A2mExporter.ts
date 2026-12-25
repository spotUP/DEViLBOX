/**
 * A2mExporter.ts - write an Adlib Tracker II (.a2m) song back to its own file.
 *
 * The file the song was loaded from (adplugFileData) and the whole grid go to the C++ writer
 * (a2m-wasm/src/a2m_wasm.cpp, public/a2m/A2mEdit.js). It decodes the file the way AdPlug does, compares every
 * cell with what the importer showed and re-encodes only what changed (notes, instruments, volumes, effects,
 * the order list), so an unedited song exports byte-identical. Cells A2M has no form for are reported.
 * Only file versions 1, 4, 5 and 8 have an editable grid (AdPlug's Ca2mLoader); later versions export as loaded.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

interface A2mEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _a2m_apply(file: number, size: number, grid: number, gridLen: number): number;
  _a2m_out(): number;
  _a2m_out_size(): number;
  _a2m_lossy(): number;
}
export type CreateA2mEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<A2mEditModule>;

const CELL_INTS = 7; // a2m_wasm.cpp kCellInts
const ROWS = 64;
const mod = singleLoad<A2mEditModule>();

/** The writer module; `create` (tests, node) overrides the browser load from public/a2m. */
function a2mEditModule(create?: CreateA2mEdit): Promise<A2mEditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreateA2mEdit }>(`${import.meta.env.BASE_URL}a2m/A2mEdit.js`).then((m) => m.default()));
}

/** File version byte of an "_A2module_" file whose grid the writer can encode (1, 4, 5, 8), else 0. */
export function writableA2mVersion(bytes: ArrayBuffer | undefined): number {
  if (!bytes || bytes.byteLength < 16) return 0;
  const b = new Uint8Array(bytes);
  if (String.fromCharCode(...b.subarray(0, 10)) !== '_A2module_') return 0;
  return [1, 4, 5, 8].includes(b[14]) ? b[14] : 0;
}

/** An "_A2module_" file of a version the writer has no encoder for (9 to 14). */
export function isUnwritableA2m(bytes: ArrayBuffer | null | undefined): boolean {
  return !!bytes && String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(10, bytes.byteLength))) === '_A2module_' && writableA2mVersion(bytes) === 0;
}

export interface A2mWriteResult { bytes: Uint8Array; lossy: number }

/** The song's file with the grid and order list written in. */
export async function writeA2m(song: TrackerSong, create?: CreateA2mEdit): Promise<A2mWriteResult> {
  const version = writableA2mVersion(song.adplugFileData);
  if (!version || !song.adplugFileData) throw new Error('A2M export needs an Adlib Tracker II file of version 1, 4, 5 or 8');
  const file = new Uint8Array(song.adplugFileData);
  const channels = version >= 5 ? 18 : 9;
  const nPat = Math.min(64, song.patterns.length);
  const grid = new Int32Array(2 + song.songPositions.length + nPat * ROWS * channels * CELL_INTS);
  let at = 0;
  grid[at++] = song.songPositions.length;
  for (const p of song.songPositions) grid[at++] = p;
  grid[at++] = nPat;
  for (let p = 0; p < nPat; p++) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < channels; c++, at += CELL_INTS) {
        const cell = song.patterns[p].channels[c]?.rows[r];
        if (!cell) { grid[at] = -1; continue; }
        grid.set([cell.note, cell.instrument, cell.volume, cell.effTyp, cell.eff, cell.effTyp2, cell.eff2], at);
      }
    }
  }
  const m = await a2mEditModule(create);
  const filePtr = m._malloc(file.length);
  const gridPtr = m._malloc(grid.byteLength);
  try {
    m.HEAPU8.set(file, filePtr);
    m.HEAP32.set(grid, gridPtr >> 2);
    if (!m._a2m_apply(filePtr, file.length, gridPtr, grid.length)) throw new Error('A2M writer rejected the song (order names a missing pattern?)');
    const out = m._a2m_out();
    return { bytes: m.HEAPU8.slice(out, out + m._a2m_out_size()), lossy: m._a2m_lossy() };
  } finally {
    m._free(filePtr);
    m._free(gridPtr);
  }
}

export interface A2mExportResult { data: Uint8Array; filename: string; warnings: string[] }

export async function exportA2m(song: TrackerSong, create?: CreateA2mEdit): Promise<A2mExportResult> {
  const { bytes, lossy } = await writeA2m(song, create);
  const base = (song.adplugFileName ?? song.name ?? 'untitled').replace(/\.[^.]+$/, '').replace(/ \[[^\]]*\]$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data: bytes, filename: `${base}.a2m`, warnings: lossy > 0 ? [`${lossy} cell(s) have no Adlib Tracker II form and were left as loaded`] : [] };
}
