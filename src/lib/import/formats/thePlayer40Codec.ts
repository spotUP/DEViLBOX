/**
 * thePlayer40Codec.ts - The Player 4.0A grid decode and edit write, both in C++ (p40a-wasm/src/p40a_wasm.cpp,
 * public/p40a/P40aEdit.js). TypeScript only moves the file and the grid in and out of the module.
 *
 * decode: the file as the replayer reads it (track back references, repeat and empty-row counts expanded), one
 * pattern per distinct 4-track position. apply: the file with every changed track appended at the file end as a
 * plain track and its pattern list words moved to it; untouched tracks keep their bytes, so an unedited grid
 * comes back byte-identical. Cells the format has no form for stay as loaded and come back as warnings in the
 * `voice N, pattern P, row R: reason; the edit was not written.` form exportedEditRefusal.ts reads.
 */
import type { Pattern } from '@/types';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

interface P40aEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _p40a_decode(file: number, size: number): number;
  _p40a_decode_len(): number;
  _p40a_apply(file: number, size: number, grid: number, gridLen: number): number;
  _p40a_out(): number;
  _p40a_out_size(): number;
  _p40a_refused(): number;
  _p40a_refused_len(): number;
  _p40a_reason(i: number): number;
}
export type CreateP40aEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<P40aEditModule>;

const CELL_INTS = 4; // p40a_wasm.cpp kCellInts: note, instrument, effTyp, eff
const loading = singleLoad<P40aEditModule>();
let loaded: P40aEditModule | null = null;

/** The codec module; `create` (tests, node) overrides the browser load from public/p40a. */
export async function loadP40aCodec(create?: CreateP40aEdit): Promise<void> {
  loaded = await loading(create ?? (() => importFile<{ default: CreateP40aEdit }>(`${import.meta.env.BASE_URL}p40a/P40aEdit.js`).then((m) => m.default())));
}

function codec(): P40aEditModule {
  if (!loaded) throw new Error('The Player 4.0A codec is not loaded (loadP40aCodec)');
  return loaded;
}

/** "P40A" magic. */
export function isThePlayer40Format(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return b.length >= 20 && b[0] === 0x50 && b[1] === 0x34 && b[2] === 0x30 && b[3] === 0x41;
}

export interface P40aCell { note: number; instrument: number; effTyp: number; eff: number }
export interface P40aSample { offset: number; length: number; loopStart: number; loopLength: number; volume: number; finetune: number }
export interface P40aDecoded { order: number[]; patterns: P40aCell[][][]; samples: P40aSample[] }

function withFile<T>(m: P40aEditModule, file: Uint8Array, run: (ptr: number) => T): T {
  const ptr = m._malloc(file.length);
  try {
    m.HEAPU8.set(file, ptr);
    return run(ptr);
  } finally {
    m._free(ptr);
  }
}

/** The grid of a Player 4.0A file (patterns[p][row][channel]), or null when the file does not decode. */
export function decodeP40a(file: Uint8Array): P40aDecoded | null {
  const m = codec();
  return withFile(m, file, (ptr) => {
    const out = m._p40a_decode(ptr, file.length);
    if (!out) return null;
    const o = m.HEAP32.slice(out >> 2, (out >> 2) + m._p40a_decode_len());
    let at = 0;
    const nPat = o[at++], nPos = o[at++];
    const order = Array.from(o.subarray(at, at + nPos)); at += nPos;
    const patterns: P40aCell[][][] = [];
    for (let p = 0; p < nPat; p++) {
      const rows = o[at++];
      const pat: P40aCell[][] = [];
      for (let r = 0; r < rows; r++) {
        const row: P40aCell[] = [];
        for (let c = 0; c < 4; c++, at += CELL_INTS) row.push({ note: o[at], instrument: o[at + 1], effTyp: o[at + 2], eff: o[at + 3] });
        pat.push(row);
      }
      patterns.push(pat);
    }
    const samples: P40aSample[] = [];
    for (let n = o[at++], i = 0; i < n; i++, at += 6) {
      samples.push({ offset: o[at], length: o[at + 1], loopStart: o[at + 2], loopLength: o[at + 3], volume: o[at + 4], finetune: o[at + 5] });
    }
    return { order, patterns, samples };
  });
}

function cString(m: P40aEditModule, ptr: number): string {
  let end = ptr;
  while (m.HEAPU8[end]) end++;
  return new TextDecoder().decode(m.HEAPU8.subarray(ptr, end));
}

/** The file with the grid written in, plus a warning per cell it could not hold. */
export function applyThePlayer40GridEdits(original: Uint8Array, patterns: readonly Pattern[]): { data: Uint8Array; warnings: string[] } {
  const m = codec();
  const sizes = patterns.map((p) => p.length);
  const grid = new Int32Array(1 + sizes.length + sizes.reduce((a, n) => a + n * 4 * CELL_INTS, 0));
  let at = 0;
  grid[at++] = patterns.length;
  for (const p of patterns) {
    grid[at++] = p.length;
    for (let r = 0; r < p.length; r++) {
      for (let c = 0; c < 4; c++, at += CELL_INTS) {
        const cell = p.channels[c]?.rows[r];
        if (cell) grid.set([cell.note, cell.instrument, cell.effTyp, cell.eff], at);
      }
    }
  }
  return withFile(m, original, (filePtr) => {
    const gridPtr = m._malloc(grid.byteLength);
    try {
      m.HEAP32.set(grid, gridPtr >> 2);
      if (!m._p40a_apply(filePtr, original.length, gridPtr, grid.length)) {
        return { data: original, warnings: ['The Player 4.0A: the grid does not match the module it was loaded from; the edits were not written.'] };
      }
      const out = m._p40a_out();
      const data = m.HEAPU8.slice(out, out + m._p40a_out_size());
      const ref = m._p40a_refused() >> 2;
      const warnings: string[] = [];
      for (let i = 0, n = m._p40a_refused_len(); i < n; i += 4) {
        const [p, c, r, why] = m.HEAP32.subarray(ref + i, ref + i + 4);
        warnings.push(`The Player 4.0A: voice ${c + 1}, pattern ${p}, row ${r}: ${cString(m, m._p40a_reason(why))}; the edit was not written.`);
      }
      return { data, warnings };
    } finally {
      m._free(gridPtr);
    }
  });
}
