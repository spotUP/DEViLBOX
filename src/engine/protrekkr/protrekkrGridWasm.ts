/**
 * Main-thread ProTrekkr module (protrekkr-wasm build, public/protrekkr/ProTrekkrGrid.js): the same replayer
 * and loader the worklet plays with. The importer and the tests read the song out of its memory, so the
 * grid holds what the engine plays. This file only loads the module and copies the song bytes in.
 */

export interface ProTrekkrModule {
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  UTF8ToString(p: number): string;
  _malloc(n: number): number;
  _free(p: number): void;
  _ptk_open(ptr: number, size: number): number;
  _ptk_error(): number;
  _ptk_restart(): number;
  _ptk_render(out: number, frames: number): number;
  _ptk_ended(): number;
  _ptk_position(): number;
  _ptk_row(): number;
  _ptk_seek(position: number): void;
  _ptk_mute(mutedTracks: number): void;
  _ptk_track_buffer(track: number): number;
  _ptk_duration_ms(): number;
  _ptk_title(): number;
  _ptk_type(): number;
  _ptk_tracks(): number;
  _ptk_song_length(): number;
  _ptk_sequence(position: number): number;
  _ptk_pattern_rows(pattern: number): number;
  /** The 42 bytes of a cell: 16 note/instrument pairs, volume, panning, 4 effect/data pairs. */
  _ptk_cell(pattern: number, row: number, track: number): number;
  /** Write a cell's 42 bytes into the song; kept across restart and in the next save. */
  _ptk_set_cell(pattern: number, row: number, track: number, bytes: number): void;
  /** Pack the song through the vendored Save_Ptk; returns the size, the bytes are at _ptk_saved(). */
  _ptk_save(): number;
  _ptk_saved(): number;
  _ptk_note_columns(track: number): number;
  _ptk_effect_columns(track: number): number;
  _ptk_bpm(): number;
  _ptk_tpb(): number;
  _ptk_active(position: number, track: number): number;
  /** Switch a track on (1) or off (0) at one position; kept across restart and in the next save. */
  _ptk_set_active(position: number, track: number, on: number): void;
  _ptk_instrument_name(instrument: number): number;
  /** Bit 0: has samples, bit 1: has a synthesizer. */
  _ptk_instrument_kind(instrument: number): number;
  /** Synth parameters: count, field name, read and write one PARASynth field of an instrument. */
  _ptk_param_count(): number;
  _ptk_param_name(id: number): number;
  _ptk_instrument_param(instrument: number, id: number): number;
  _ptk_set_instrument_param(instrument: number, id: number, value: number): void;
  _ptk_log_enable(on: number): void;
  _ptk_log_count(): number;
  /** Per started note: position, row, track, note column, raw note, instrument (int32 each). */
  _ptk_log_ptr(): number;
  _ptk_key_open(ptr: number, size: number): number;
  _ptk_key_on(instrument: number, note: number, volume: number): void;
  _ptk_key_off(): void;
}
type CreateProTrekkr = (opts?: { locateFile?: (f: string) => string; wasmBinary?: Uint8Array }) => Promise<ProTrekkrModule>;

let mod: Promise<ProTrekkrModule> | null = null;

/** The shared module. Node (tests, CLI tools) loads it from public/protrekkr on disk. */
export function protrekkrModule(): Promise<ProTrekkrModule> {
  if (!mod) {
    // a browser worker has no window either: only a real node process (or vitest, which clears process.versions) loads from disk
    const node = !!import.meta.env.VITEST || (typeof process !== 'undefined' && !!process.versions?.node);
    const dir = node ? `${process.cwd()}/public/protrekkr/` : `${import.meta.env.BASE_URL}protrekkr/`;
    // happy-dom gives vitest a window, so Emscripten takes its web path (sync XHR): hand it the bytes from disk
    const wasmBinary = node ? import(/* @vite-ignore */ 'node:fs').then((fs: typeof import('node:fs')) => fs.readFileSync(`${dir}ProTrekkrGrid.wasm`)) : undefined;
    mod = Promise.all([import(/* @vite-ignore */ `${node ? 'file://' : ''}${dir}ProTrekkrGrid.js`), wasmBinary])
      .then(([m, bin]: [{ default: CreateProTrekkr }, Uint8Array | undefined]) => m.default(node ? { locateFile: (f) => dir + f, wasmBinary: bin } : undefined));
  }
  return mod;
}

/** Open a song in the shared module; throws with the loader's reason when it refuses the file. */
export async function openProTrekkrSong(bytes: Uint8Array): Promise<ProTrekkrModule> {
  const m = await protrekkrModule();
  const ptr = m._malloc(bytes.length);
  if (!ptr) throw new Error('out of memory');
  m.HEAPU8.set(bytes, ptr);
  const ok = m._ptk_open(ptr, bytes.length);
  m._free(ptr);
  if (!ok) throw new Error(m.UTF8ToString(m._ptk_error()));
  return m;
}

/** The synth parameters of one instrument slot, keyed by Synth_Parameters field name. */
export function readProTrekkrParams(m: ProTrekkrModule, instrument: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let id = 0, n = m._ptk_param_count(); id < n; id++) out[m.UTF8ToString(m._ptk_param_name(id))] = m._ptk_instrument_param(instrument, id);
  return out;
}

/** Write the given synth parameters into one instrument slot (unknown keys and non-numbers are skipped). */
export function writeProTrekkrParams(m: ProTrekkrModule, instrument: number, params: Record<string, unknown>): void {
  for (let id = 0, n = m._ptk_param_count(); id < n; id++) {
    const v = params[m.UTF8ToString(m._ptk_param_name(id))];
    if (typeof v === 'number') m._ptk_set_instrument_param(instrument, id, v | 0);
  }
}
