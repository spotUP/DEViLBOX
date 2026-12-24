/**
 * Epic MegaGames MASI new PSM writer: the PBOD re-encoding runs in C++ (psm-wasm/src/psm_export.cpp,
 * public/psm/PsmEdit.js). An unedited song comes back byte-identical; edited cells are written into their PBOD while
 * every unchanged event keeps its original bytes. This file only copies numbers in and out.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface PsmEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _psm_export(src: number, size: number, cells: number, numPatterns: number, numChannels: number,
    patRows: number, positions: number, numPositions: number): number;
  _psm_out(): number;
  _psm_out_size(): number;
  _psm_error(): number;
  _psm_dropped_effects(): number;
  _psm_unwritten_cells(): number;
  _psm_orders_ignored(): number;
  UTF8ToString(p: number): string;
}
export type CreatePsmEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<PsmEditModule>;

const CELL_INTS = 5; // psm_export.cpp kCellInts
const mod = singleLoad<PsmEditModule>();

export function psmEditModule(create?: CreatePsmEdit): Promise<PsmEditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreatePsmEdit }>(`${import.meta.env.BASE_URL}psm/PsmEdit.js`).then((m) => m.default()));
}

/** A song loaded from a new (MASI "PSM " + "FILE") PSM file (PSMParser.ts _parseNewPSM). PSM16 is not this format. */
export function isNewPsmSong(song: TrackerSong): boolean {
  const fmt = song.patterns[0]?.importMetadata?.sourceFormat;
  return (fmt === 'PSM' || fmt === 'PSM (Sinaria)') && !!song.libopenmptFileData;
}

export async function exportPSM(
  song: TrackerSong,
  baseName: string,
  create?: CreatePsmEdit,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  const src = new Uint8Array(song.libopenmptFileData!);
  const m = await psmEditModule(create);
  const numChannels = song.patterns[0]?.channels.length ?? 0;
  const cellCount = song.patterns.reduce((n, p) => n + numChannels * p.length, 0);
  const srcPtr = m._malloc(src.length);
  const cellsPtr = m._malloc(Math.max(4, cellCount * CELL_INTS * 4));
  const rowsPtr = m._malloc(Math.max(4, song.patterns.length * 4));
  const posPtr = m._malloc(Math.max(4, song.songPositions.length * 4));
  try {
    m.HEAPU8.set(src, srcPtr);
    let k = cellsPtr >> 2;
    song.patterns.forEach((p, i) => {
      m.HEAP32[(rowsPtr >> 2) + i] = p.length;
      for (let c = 0; c < numChannels; c++) {
        for (let r = 0; r < p.length; r++, k += CELL_INTS) {
          const cell = p.channels[c]?.rows[r];
          m.HEAP32.set([cell?.note ?? 0, cell?.instrument ?? 0, cell?.volume ?? 0, cell?.effTyp ?? 0, cell?.eff ?? 0], k);
        }
      }
    });
    m.HEAP32.set(song.songPositions, posPtr >> 2);
    const ok = m._psm_export(srcPtr, src.length, cellsPtr, song.patterns.length, numChannels, rowsPtr, posPtr,
      song.songPositions.length);
    if (!ok) throw new Error(`PSM export failed: ${m.UTF8ToString(m._psm_error())}`);
    const out = m.HEAPU8.slice(m._psm_out(), m._psm_out() + m._psm_out_size());
    const warnings: string[] = [];
    const dropped = m._psm_dropped_effects();
    if (dropped > 0) warnings.push(`${dropped} note(s) or effect(s) with no PSM encoding were not saved`);
    const unwritten = m._psm_unwritten_cells();
    if (unwritten > 0) warnings.push(`${unwritten} cell(s) in patterns the file has no pattern chunk for were not saved`);
    if (m._psm_orders_ignored()) warnings.push('order list changes are not saved; the original order list is kept');
    return { data: new Blob([out], { type: 'application/octet-stream' }), filename: `${baseName}.psm`, warnings };
  } finally {
    [srcPtr, cellsPtr, rowsPtr, posPtr].forEach((p) => m._free(p));
  }
}
