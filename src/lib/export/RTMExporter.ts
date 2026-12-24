/**
 * Real Tracker 2 (.rtm) writer: the pattern re-encoding runs in C++ (rtm-wasm/src/rtm_export.cpp,
 * public/rtm/RtmEdit.js). An unedited song comes back byte-identical; edited cells are encoded into their pattern while
 * every unchanged row and event keeps its original bytes. This file only copies numbers in and out.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { importFile, singleLoad } from '@engine/audio/loadOnce';

export interface RtmEditModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _rtm_export(src: number, size: number, cells: number, numPatterns: number, numChannels: number,
    patRows: number, positions: number, numPositions: number): number;
  _rtm_out(): number;
  _rtm_out_size(): number;
  _rtm_error(): number;
  _rtm_dropped_effects(): number;
  _rtm_unwritten_volumes(): number;
  _rtm_orders_ignored(): number;
  UTF8ToString(p: number): string;
}
export type CreateRtmEdit = (opts?: { locateFile?: (f: string) => string }) => Promise<RtmEditModule>;

const CELL_INTS = 7; // rtm_export.cpp kCellInts
const mod = singleLoad<RtmEditModule>();

export function rtmEditModule(create?: CreateRtmEdit): Promise<RtmEditModule> {
  if (create) return mod(create);
  return mod(() => importFile<{ default: CreateRtmEdit }>(`${import.meta.env.BASE_URL}rtm/RtmEdit.js`).then((m) => m.default()));
}

/** A song loaded from an RTM file (RTMParser.ts parseRTMFile) with its original bytes kept. */
export function isRtmSong(song: TrackerSong): boolean {
  return song.patterns[0]?.importMetadata?.sourceFormat === 'RTM' && !!song.libopenmptFileData;
}

export async function exportRTM(
  song: TrackerSong,
  baseName: string,
  create?: CreateRtmEdit,
): Promise<{ data: Blob; filename: string; warnings: string[] }> {
  const src = new Uint8Array(song.libopenmptFileData!);
  const m = await rtmEditModule(create);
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
    const ok = m._rtm_export(srcPtr, src.length, cellsPtr, song.patterns.length, numChannels, rowsPtr, posPtr,
      song.songPositions.length);
    if (!ok) throw new Error(`RTM export failed: ${m.UTF8ToString(m._rtm_error())}`);
    const out = m.HEAPU8.slice(m._rtm_out(), m._rtm_out() + m._rtm_out_size());
    const warnings: string[] = [];
    const dropped = m._rtm_dropped_effects();
    if (dropped > 0) warnings.push(`${dropped} note(s) or effect(s) with no RTM encoding were not saved`);
    const unwritten = m._rtm_unwritten_volumes();
    if (unwritten > 0) warnings.push(`${unwritten} volume column value(s) were not saved (RTM has no volume column)`);
    if (m._rtm_orders_ignored()) warnings.push('order list changes are not saved (positions must name existing or added patterns); the original order list is kept');
    return { data: new Blob([out], { type: 'application/octet-stream' }), filename: `${baseName}.rtm`, warnings };
  } finally {
    [srcPtr, cellsPtr, rowsPtr, posPtr].forEach((p) => m._free(p));
  }
}
