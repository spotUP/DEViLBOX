/**
 * General DigiMusic (.gdm) writer: the pattern re-encoding runs in C++ (gdm-wasm/src/gdm_export.cpp,
 * public/gdm/GdmEdit.js). An unedited song comes back byte-identical; edited cells are encoded into their pattern while
 * every unchanged row and event keeps its original bytes. This file only copies numbers in and out.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface GdmEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _gdm_export(src: number, size: number, cells: number, numPatterns: number, numChannels: number,
    patRows: number, positions: number, numPositions: number): number;
  _gdm_out(): number;
  _gdm_out_size(): number;
  _gdm_error(): number;
  _gdm_dropped_effects(): number;
  _gdm_unwritten_cells(): number;
  _gdm_orders_ignored(): number;
  UTF8ToString(p: number): string;
}
export type CreateGdmEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<GdmEditModule>;

const CELL_INTS = 7; // gdm_export.cpp kCellInts
const mod = singleLoad<GdmEditModule>();

export function gdmEditModule(create?: CreateGdmEdit): Promise<GdmEditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreateGdmEdit }>(`${import.meta.env.BASE_URL}gdm/GdmEdit.js`).then((m) => m.default()));
}

/** A song loaded from a GDM file (GDMParser.ts parseGDMFile) with its original bytes kept. */
export function isGdmSong(song: TrackerSong): boolean {
  return song.patterns[0]?.importMetadata?.sourceFormat === 'GDM' && !!song.libopenmptFileData;
}

export async function exportGDM(
  song: TrackerSong,
  baseName: string,
  create?: CreateGdmEdit,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  const src = new Uint8Array(song.libopenmptFileData!);
  const m = await gdmEditModule(create);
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
          m.HEAP32.set([cell?.note ?? 0, cell?.instrument ?? 0, cell?.volume ?? 0, cell?.effTyp ?? 0, cell?.eff ?? 0,
            cell?.effTyp2 ?? 0, cell?.eff2 ?? 0], k);
        }
      }
    });
    m.HEAP32.set(song.songPositions, posPtr >> 2);
    const ok = m._gdm_export(srcPtr, src.length, cellsPtr, song.patterns.length, numChannels, rowsPtr, posPtr,
      song.songPositions.length);
    if (!ok) throw new Error(`GDM export failed: ${m.UTF8ToString(m._gdm_error())}`);
    const out = m.HEAPU8.slice(m._gdm_out(), m._gdm_out() + m._gdm_out_size());
    const warnings: string[] = [];
    const dropped = m._gdm_dropped_effects();
    if (dropped > 0) warnings.push(`${dropped} note(s) or effect(s) with no GDM encoding were not saved`);
    const unwritten = m._gdm_unwritten_cells();
    if (unwritten > 0) warnings.push(`${unwritten} cell(s) on rows past 64 were not saved (GDM patterns hold 64 rows)`);
    if (m._gdm_orders_ignored()) warnings.push('order list changes are not saved (1 to 256 positions of existing patterns); the original order list is kept');
    return { data: new Blob([out], { type: 'application/octet-stream' }), filename: `${baseName}.gdm`, warnings };
  } finally {
    [srcPtr, cellsPtr, rowsPtr, posPtr].forEach((p) => m._free(p));
  }
}
