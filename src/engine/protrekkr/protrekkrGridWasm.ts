/**
 * Main-thread ProTrekkr module (protrekkr-wasm build, public/protrekkr/ProTrekkrGrid.js): the same replayer
 * and loader the worklet plays with. The importer and the tests read the song out of its memory, so the
 * grid holds what the engine plays. This file only loads the module and copies the song bytes in.
 */
import { importFile, singleLoad } from '@engine/audio/loadOnce';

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
  _ptk_seek(position: number, row: number): void;
  _ptk_mute(mutedTracks: number): void;
  _ptk_track_buffer(track: number): number;
  _ptk_duration_ms(): number;
  _ptk_title(): number;
  _ptk_type(): number;
  _ptk_tracks(): number;
  _ptk_song_length(): number;
  _ptk_sequence(position: number): number;
  /** Pattern numbers, one byte per position, 1 to 255 of them. */
  _ptk_set_order(patterns: number, length: number): void;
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
  /** Set the name Save_Ptk writes for a slot (C string pointer, up to 20 bytes). */
  _ptk_set_instrument_name(instrument: number, name: number): void;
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
  _ptk_key_off(instrument: number): void;
  /** Song fields (master, reverb, track FX, samples, MIDI, 303): id by name, index per field. Edits survive restarts and save. */
  _ptk_field_count(): number;
  _ptk_field_name(id: number): number;
  _ptk_field_size(id: number): number;
  _ptk_field_read_only(id: number): number;
  _ptk_field(id: number, index: number): number;
  _ptk_set_field(id: number, index: number, value: number): void;
  /** Sample PCM (int16) of instrument i, split s, channel ch; 0 when empty. Length is the sample.length field. */
  _ptk_sample_pcm(instrument: number, split: number, channel: number): number;
  _ptk_303_scale(unit: number): number;
  _ptk_303_length(unit: number, pattern: number): number;
  _ptk_303_tone(unit: number, pattern: number, step: number): number;
  _ptk_303_flags(unit: number, pattern: number, step: number): number;
  _ptk_303_set_step(unit: number, pattern: number, step: number, tone: number, flags: number): void;
  _ptk_303_set_length(unit: number, pattern: number, length: number): void;
  /** Playback-only mute of one 303 unit (not saved). */
  _ptk_303_set_mute(unit: number, on: number): void;
  _ptk_303_mute(): number;
}
type CreateProTrekkr = (opts?: { locateFile?: (f: string) => string; wasmBinary?: Uint8Array }) => Promise<ProTrekkrModule>;

const mod = singleLoad<ProTrekkrModule>();

/** The shared module. Node (tests, CLI tools) loads it from public/protrekkr on disk. */
export function protrekkrModule(): Promise<ProTrekkrModule> {
  return mod(() => {
    // a browser worker has no window either: only a real node process (or vitest, which clears process.versions) loads from disk
    const node = !!import.meta.env.VITEST || (typeof process !== 'undefined' && !!process.versions?.node);
    const dir = node ? `${process.cwd()}/public/protrekkr/` : `${import.meta.env.BASE_URL}protrekkr/`;
    // happy-dom gives vitest a window, so Emscripten takes its web path (sync XHR): hand it the bytes from disk
    const wasmBinary = node ? import(/* @vite-ignore */ 'node:fs').then((fs: typeof import('node:fs')) => fs.readFileSync(`${dir}ProTrekkrGrid.wasm`)) : undefined;
    return Promise.all([importFile<{ default: CreateProTrekkr }>(`${node ? 'file://' : ''}${dir}ProTrekkrGrid.js`), wasmBinary])
      .then(([m, bin]) => m.default(node ? { locateFile: (f) => dir + f, wasmBinary: bin } : undefined));
  });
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
  // Sample page: per-split fields of the splits holding a sample, plus the per-instrument beat sync.
  for (let s = 0; s < 16; s++) {
    if (!out[`sample_type_${s}`]) continue;
    for (const f of PROTREKKR_SPLIT_FIELDS) out[`sample.${f}.${s}`] = readProTrekkrField(m, `sample.${f}`, instrument * 16 + s);
  }
  for (const f of PROTREKKR_INSTRUMENT_SAMPLE_FIELDS) out[`sample.${f}`] = readProTrekkrField(m, `sample.${f}`, instrument);
  return out;
}

/** Per-split sample fields carried in instrument.parameters as `sample.<field>.<split>` (shim index inst*16+split). */
export const PROTREKKR_SPLIT_FIELDS = ['loop_start', 'loop_end', 'loop_type', 'length', 'finetune', 'amplify', 'decay', 'channels'] as const;
/** Per-instrument sample fields carried as `sample.<field>` (shim index inst). */
export const PROTREKKR_INSTRUMENT_SAMPLE_FIELDS = ['beat_sync', 'beat_lines', 'pack', 'mp3_bitrate', 'at3_bitrate'] as const;

/** Shim field name and index for a `sample.*` parameter key, or null when the key is not one. Mirrored in ProTrekkr.worklet.js. */
export function protrekkrSampleKey(key: string, instrument: number): { field: string; index: number } | null {
  const m = /^(sample\.[a-z][a-z0-9_]*)(?:\.(\d+))?$/.exec(key);
  if (!m) return null;
  return { field: m[1], index: m[2] === undefined ? instrument : instrument * 16 + Number(m[2]) };
}

/** Write the given synth parameters into one instrument slot (unknown keys and non-numbers are skipped). */
export function writeProTrekkrParams(m: ProTrekkrModule, instrument: number, params: Record<string, unknown>): void {
  for (let id = 0, n = m._ptk_param_count(); id < n; id++) {
    const v = params[m.UTF8ToString(m._ptk_param_name(id))];
    if (typeof v === 'number') m._ptk_set_instrument_param(instrument, id, v | 0);
  }
  // Sample fields go through the field table untruncated (amplify and decay are floats; read-only ones are ignored by the shim).
  for (const [key, v] of Object.entries(params)) {
    const k = typeof v === 'number' ? protrekkrSampleKey(key, instrument) : null;
    if (k) writeProTrekkrField(m, k.field, k.index, v as number);
  }
}

const fieldIds = new WeakMap<ProTrekkrModule, Map<string, number>>();

/** Field id by name ('master.bpm', 'track.cutoff', 'sample.loop_start', '303.tune', ...); throws on an unknown name. */
export function protrekkrFieldId(m: ProTrekkrModule, name: string): number {
  let ids = fieldIds.get(m);
  if (!ids) {
    ids = new Map();
    for (let id = 0, n = m._ptk_field_count(); id < n; id++) ids.set(m.UTF8ToString(m._ptk_field_name(id)), id);
    fieldIds.set(m, ids);
  }
  const id = ids.get(name);
  if (id === undefined) throw new Error(`unknown ProTrekkr field ${name}`);
  return id;
}

/** Read one song field. Index: track, unit, inst*16+split for samples, entry for arrays; 0 for scalars. */
export function readProTrekkrField(m: ProTrekkrModule, name: string, index = 0): number {
  return m._ptk_field(protrekkrFieldId(m, name), index);
}

/** Write one song field; the shim keeps the edit across restarts and ptk_save writes it. */
export function writeProTrekkrField(m: ProTrekkrModule, name: string, index: number, value: number): void {
  m._ptk_set_field(protrekkrFieldId(m, name), index, value);
}

/** Copy of one sample channel's PCM, or null when the slot is empty. */
export function protrekkrSamplePcm(m: ProTrekkrModule, instrument: number, split: number, channel: number): Int16Array | null {
  const ptr = m._ptk_sample_pcm(instrument, split, channel);
  const len = readProTrekkrField(m, 'sample.length', instrument * 16 + split);
  return ptr && len > 0 ? new Int16Array(m.HEAPU8.buffer, ptr, len).slice() : null;
}
