/**
 * DSMI AMF writer: the track re-packing runs in C++ (amf-wasm/src/amf_export.cpp, public/amf/AmfEdit.js). An unedited
 * song comes back byte-identical; an edited channel becomes a new (deduplicated) track. This file only copies numbers
 * in and out.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface AmfEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _amf_export(src: number, size: number, cells: number, numPatterns: number, numChannels: number,
    patRows: number, positions: number, numPositions: number): number;
  _amf_out(): number;
  _amf_out_size(): number;
  _amf_error(): number;
  _amf_dropped_effects(): number;
  UTF8ToString(p: number): string;
}
export type CreateAmfEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<AmfEditModule>;

const CELL_INTS = 5; // amf_export.cpp kCellInts
const mod = singleLoad<AmfEditModule>();

export function amfEditModule(create?: CreateAmfEdit): Promise<AmfEditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreateAmfEdit }>(`${import.meta.env.BASE_URL}amf/AmfEdit.js`).then((m) => m.default()));
}

/** A song loaded from a DSMI AMF file (AMFParser.ts parseDSMIAMF). */
export function isDsmiAmfSong(song: TrackerSong): boolean {
  return song.patterns[0]?.importMetadata?.sourceFormat === 'AMF_DSMI' && !!song.libopenmptFileData;
}

export async function exportAMF(
  song: TrackerSong,
  baseName: string,
  create?: CreateAmfEdit,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  const src = new Uint8Array(song.libopenmptFileData!);
  const m = await amfEditModule(create);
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
          // amf_export.cpp takes OpenMPT notes (command + 1); the grid is 12 lower (FT2 naming).
          // shortcut: notes the grid cannot show (command < 12 or > 107) arrive as 0 and are dropped; widen the grid range to keep them.
          const note = cell?.note ?? 0;
          m.HEAP32.set([note >= 1 && note <= 96 ? note + 12 : note, cell?.instrument ?? 0, cell?.volume ?? 0, cell?.effTyp ?? 0, cell?.eff ?? 0], k);
        }
      }
    });
    m.HEAP32.set(song.songPositions, posPtr >> 2);
    const ok = m._amf_export(srcPtr, src.length, cellsPtr, song.patterns.length, numChannels, rowsPtr, posPtr,
      song.songPositions.length);
    if (!ok) throw new Error(`AMF export failed: ${m.UTF8ToString(m._amf_error())}`);
    const out = m.HEAPU8.slice(m._amf_out(), m._amf_out() + m._amf_out_size());
    const dropped = m._amf_dropped_effects();
    const warnings = dropped > 0 ? [`${dropped} effect(s) with no DSMI AMF command were not saved`] : [];
    return { data: new Blob([out], { type: 'application/octet-stream' }), filename: `${baseName}.amf`, warnings };
  } finally {
    [srcPtr, cellsPtr, rowsPtr, posPtr].forEach((p) => m._free(p));
  }
}
