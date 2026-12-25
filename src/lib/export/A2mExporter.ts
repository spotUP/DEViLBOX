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
import type { TrackerCell } from '@/types';
import { importFile, singleLoad } from '@engine/audio/loadOnce';
import { ADPLUG_FX } from '@/lib/import/formats/adplugEffectGlyphs';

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

/** encodeEffect in a2m_wasm.cpp: the grid effects some file effect of this version reads back as. A2mExporter.test.ts runs the writer on every pair. */
function storesEffect(version: number, typ: number, val: number): boolean {
  const old = version < 5, hi = val >> 4, lo = val & 0x0f;
  if (typ <= 6) return true;
  switch (typ) {
    case 10: return !old || hi === 0 || lo === 0;
    case 11: case 12: case 13: return true;
    case 14: return hi === 1 || hi === 2 || hi === 0xa || hi === 0xb || (hi === 9 && lo > 0) || (hi === 0xe && !old);
    case 15: return val > 0 && val <= 0x1f;
    case 20: return old && val === 0;
    case ADPLUG_FX.tempo: return true;
    case ADPLUG_FX.operatorLevel: return old;
    case ADPLUG_FX.extended:
      if (val === 0x3f || hi <= 1) return true;
      return old ? (hi >= 10 && hi <= 14) || (hi === 15 && lo > 0) : hi === 2 || hi >= 9;
    case ADPLUG_FX.speedOrTempo: return !old && (val === 0 || val > 0x1f);
    case ADPLUG_FX.longSpeed: return val > 0x1f;
    case ADPLUG_FX.modulatorVolume: case ADPLUG_FX.carrierVolume: case ADPLUG_FX.ignored: return !old;
    case ADPLUG_FX.slideUpOnce: case ADPLUG_FX.slideDownOnce: return val > 0x0f;
    case ADPLUG_FX.waveform: return !old || lo === 0xf;
    case ADPLUG_FX.tickDelay: return !old && val <= 0x0f;
    default: return false;
  }
}

/**
 * Why the writer would drop part of `cell`, typed over `was`, or null: the sync twin of a2m_apply's `lossy` rule.
 * Only fields that changed are judged, so what the song already holds never blocks another edit.
 */
export function a2mCellRefusal(
  file: ArrayBuffer | null | undefined, cell: TrackerCell, was: TrackerCell | undefined,
): string | null {
  const version = writableA2mVersion(file ?? undefined);
  if (!file || !version) return null;
  const now = (f: 'note' | 'instrument' | 'volume' | 'effTyp' | 'eff' | 'effTyp2' | 'eff2'): number => cell[f] ?? 0;
  const changed = (...fields: Array<Parameters<typeof now>[0]>): boolean => fields.some((f) => now(f) !== (was?.[f] ?? 0));
  const files = `AdLib Tracker 2 files of version ${version < 5 ? '1 to 4' : '5 to 8'}`;
  if (changed('note') && now('note') > 97) return `${files} have no such note`;
  if (changed('instrument') && now('instrument') > 250) return `${files} store instruments up to 250`;
  if (changed('effTyp2', 'eff2') && (now('effTyp2') || now('eff2'))) return `${files} have no second effect column`;
  const effect = now('effTyp') !== 0 || now('eff') !== 0, effectTyped = effect && changed('effTyp', 'eff');
  if (effectTyped && !storesEffect(version, now('effTyp'), now('eff'))) {
    return `${files} cannot store this effect${[10, 14, 15].includes(now('effTyp')) ? ' with this value' : ''}`;
  }
  const volume = now('volume');
  if (!volume || !(effectTyped || changed('volume'))) return null;
  if (volume < 0x10 || volume > 0x50) return `${files} cannot store this volume column value`;
  // The volume is written as an effect.
  return effect ? `${files} store a volume in the effect column, so a cell cannot have both` : null;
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
