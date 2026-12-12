/**
 * DtlParser.ts - Drum Traker (.dtl), the sequencer of Drum Blaster (Larry Tipton, Epic MegaGames 1991).
 *
 * Spec: thoughts/shared/research/2026-12-12-drum-traker-dtl-format.md. The song and its sound library
 * DB.LIB (a companion beside the song, like KDM's waves.kwv) are decoded in dtl-wasm (dtl_wasm.c);
 * TypeScript only calls it and builds the sample-tracker song: 8 channels x 32 rows per pattern, one
 * DB.LIB sound per track as instrument, played by the sample engine.
 *
 * Timing (a guess, not measured): the tempo word (11..20) is read as BPM / 10 with 4 steps per beat
 * (header word 0x19 = 16 steps per bar), so one step is 1.5 / tempo s = speed 6 at BPM tempo * 10.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import { createSamplerInstrument } from './AmigaUtils';

export const DTL_TRACKS = 8;
export const DTL_ROWS = 32;
const HEAD_INTS = 2 + DTL_TRACKS * 4;
export const DTL_SPEED = 6;
/** One tempo unit = 10 BPM at speed 6 (see header comment: a guess). */
export const DTL_BPM_PER_TEMPO = 10;

export interface DtlWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _dtl_patterns(song: number, len: number): number;
  _dtl_decode(song: number, len: number, lib: number, libLen: number, out: number): number;
  _dtl_encode(song: number, len: number, grid: number, pats: number, tempo: number, dst: number): number;
  HEAPU8: Uint8Array;
  HEAP8: Int8Array;
  HEAP32: Int32Array;
}

let loading: Promise<DtlWasmModule> | null = null;

/** Loader follows QuartetPsgInstrWasm (public/dtl/). */
export function getDtlModule(): Promise<DtlWasmModule> {
  loading ??= (async () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const [jsText, wasmBinary] = await Promise.all([
      fetch(`${baseUrl}dtl/Dtl.js`).then((r) => r.text()),
      fetch(`${baseUrl}dtl/Dtl.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(jsText + '; return createDtl;')() as
      (opts?: Record<string, unknown>) => Promise<DtlWasmModule>;
    return factory({ wasmBinary, print: () => {}, printErr: () => {} });
  })().catch((err: unknown) => { loading = null; throw err; });
  return loading;
}

export function isDtlFormat(bytes: Uint8Array): boolean {
  if (bytes.length < 0xD1 || bytes[0] !== 0x44 || bytes[1] !== 0x54 || bytes[2] !== 0x4C || bytes[3] !== 0) return false;
  const patterns = (bytes[0x1B] | (bytes[0x1C] << 8)) + 1;
  return bytes.length === 0xD1 + patterns * 256;
}

const ascii = (b: Uint8Array) => String.fromCharCode(...b).replace(/\0.*$/s, '').trim();

/** `lib` is DB.LIB, the companion sound library. */
export async function parseDtlFile(bytes: Uint8Array, filename: string, lib: Uint8Array): Promise<TrackerSong | null> {
  const m = await getDtlModule();
  const outInts = HEAD_INTS + Math.max(0, bytes.length - 0xD1);
  const pSong = m._malloc(bytes.length), pLib = m._malloc(lib.length), pOut = m._malloc(outInts * 4);
  try {
    m.HEAPU8.set(bytes, pSong);
    m.HEAPU8.set(lib, pLib);
    const pats = m._dtl_decode(pSong, bytes.length, pLib, lib.length, pOut);
    if (pats < 0) return null;
    const o = m.HEAP32.subarray(pOut >> 2, (pOut >> 2) + outInts);
    const tempo = o[1];

    const instruments: InstrumentConfig[] = [];
    for (let t = 0; t < DTL_TRACKS; t++) {
      const [off, frames, rate] = [o[2 + t * 4], o[3 + t * 4], o[4 + t * 4]];
      const name = ascii(bytes.subarray(0x21 + t * 9, 0x29 + t * 9));
      if (off < 0) {
        console.warn(`[DtlParser] ${filename}: sound ${name} is not in DB.LIB`);
        instruments.push(createSamplerInstrument(t + 1, name, new Uint8Array(2), 0, 11000, 0, 0, true));
        continue;
      }
      // Signed 8-bit PCM: dtl_decode converted the library copy in place.
      const pcm = new Uint8Array(m.HEAP8.buffer, pLib + off, frames).slice();
      instruments.push(createSamplerInstrument(t + 1, name, pcm, 64, rate, 0, 0, true));
    }

    const grid = o.subarray(HEAD_INTS);
    const patterns: Pattern[] = Array.from({ length: pats }, (_, p) => ({
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length: DTL_ROWS,
      channels: Array.from({ length: DTL_TRACKS }, (_, ch) => ({
        id: `channel-${ch}`, name: instruments[ch].name, muted: false, solo: false, collapsed: false,
        volume: 100, pan: 0, instrumentId: null, color: null,
        rows: Array.from({ length: DTL_ROWS }, (_, r): TrackerCell => {
          const note = grid[(p * DTL_ROWS + r) * DTL_TRACKS + ch];
          return { note, instrument: note ? ch + 1 : 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
        }),
      })),
      importMetadata: {
        sourceFormat: 'DTL', sourceFile: filename, importedAt: new Date().toISOString(),
        originalChannelCount: DTL_TRACKS, originalPatternCount: pats, originalInstrumentCount: DTL_TRACKS,
      },
    }));
    const positions = patterns.map((_, p) => p);
    return {
      name: ascii(bytes.subarray(4, 0x19)) || filename.replace(/\.dtl$/i, ''),
      // Plays on the sample engine as a note-number sample song, as 669/MTM do.
      format: 'XM' as TrackerFormat,
      patterns,
      instruments,
      songPositions: positions,
      songLength: positions.length,
      restartPosition: 0,
      numChannels: DTL_TRACKS,
      initialSpeed: DTL_SPEED,
      initialBPM: tempo * DTL_BPM_PER_TEMPO,
      linearPeriods: false,
      dtlFileData: bytes.slice().buffer as ArrayBuffer,
    };
  } finally {
    m._free(pSong); m._free(pLib); m._free(pOut);
  }
}
