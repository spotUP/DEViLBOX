/**
 * OpenMPTSoundlib — TypeScript wrapper for the OpenMPT CSoundFile WASM module
 *
 * Provides full read/write access to tracker modules via the reference
 * OpenMPT implementation compiled to WebAssembly. Supports:
 * - Loading 56+ formats (MOD, XM, IT, S3M, MPTM, MO3, 669, AMF, AMS, DBM, DIGI, DMF, DSM, FAR, GDM, etc.)
 * - Reading/writing pattern cells (note, instrument, volume, effects)
 * - Reading/writing sample PCM data
 * - Reading instrument/sample metadata
 * - Saving to MOD, XM, IT, S3M
 */
import { singleLoad } from '@engine/audio/loadOnce';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type WasmModule = any;

export interface ModuleInfo {
  title: string;
  type: string;
  numChannels: number;
  numOrders: number;
  numPatterns: number;
  numInstruments: number;
  numSamples: number;
  initialSpeed: number;
  initialBPM: number;
  linearSlides: boolean;
}

export interface PatternCell {
  note: number;       // 0=none, 1-120=notes, 255=keyoff, 254=notecut, 253=fade
  instrument: number; // 0=none, 1-based
  volcmd: number;     // Volume column command
  vol: number;        // Volume column value
  command: number;    // Effect command
  param: number;      // Effect parameter
}

export interface SampleInfo {
  name: string;
  length: number;
  loopStart: number;
  loopEnd: number;
  sustainStart: number;
  sustainEnd: number;
  c5Speed: number;
  globalVol: number;
  defaultVol: number;
  pan: number;
  relativeTone: number;
  fineTune: number;
  is16Bit: boolean;
  isStereo: boolean;
  hasLoop: boolean;
  hasSustainLoop: boolean;
  pingPongLoop: boolean;
  /** The 11 OPL register bytes of an AdLib instrument, else null. */
  adlib: number[] | null;
}

export type SaveFormat = 'mod' | 'xm' | 'it' | 's3m';

let wasmInstance: WasmModule | null = null;
const wasmLoad = singleLoad<WasmModule>();

/**
 * Load the WASM module (cached after first call)
 */
async function getModule(): Promise<WasmModule> {
  if (wasmInstance) return wasmInstance;

  return wasmLoad(async () => {
    // Node (vitest, CLI tools) has no <script> loading: read the glue and the wasm from public/openmpt on disk.
    // Same test as digMugEditWasm.ts: vitest clears process.versions, so check its flag too.
    if (import.meta.env.VITEST || (typeof process !== 'undefined' && !!process.versions?.node && typeof document === 'undefined')) {
      const { readFile } = await import(/* @vite-ignore */ 'node:fs/promises');
      const dir = `${process.cwd()}/public/openmpt/`;
      const [js, wasm] = await Promise.all([readFile(`${dir}OpenMPTSoundlib.js`, 'utf8'), readFile(`${dir}OpenMPTSoundlib.wasm`)]);
      const nodeFactory = new Function(`${js}\nreturn createOpenMPTSoundlib;`)() as (cfg: object) => Promise<WasmModule>;
      wasmInstance = await nodeFactory({ wasmBinary: wasm });
      return wasmInstance;
    }

    // The Emscripten JS glue uses IIFE / CommonJS — inject via <script> tag
    // so `createOpenMPTSoundlib` lands on globalThis.
    const scriptUrl = '/openmpt/OpenMPTSoundlib.js';

    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = scriptUrl;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Failed to load OpenMPTSoundlib.js'));
      document.head.appendChild(script);
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const factory = (globalThis as any).createOpenMPTSoundlib;
    if (!factory) throw new Error('createOpenMPTSoundlib not found after script load');

    wasmInstance = await factory({
      locateFile: (path: string) => `/openmpt/${path}`,
    });
    return wasmInstance;
  });
}

/**
 * Load the soundlib WASM now, so the first caller that needs it does not pay
 * the script + compile cost (~370 ms in Chrome dev) at that moment.
 */
export async function preloadSoundlib(): Promise<void> {
  await getModule();
}

// ─── Module lifecycle ──────────────────────────────────────────────────────

/**
 * Load a tracker module from an ArrayBuffer.
 * Supports 56+ formats: MOD, XM, IT, S3M, MPTM, MO3, and many more.
 */
export async function loadModule(buffer: ArrayBuffer): Promise<boolean> {
  const m = await getModule();
  const ptr = m._malloc(buffer.byteLength);
  m.HEAPU8.set(new Uint8Array(buffer), ptr);
  const result = m._osl_load(ptr, buffer.byteLength);
  m._free(ptr);
  return result === 1;
}

/**
 * Create a new empty module.
 * @param format 0=MOD, 1=XM, 2=IT, 3=S3M
 */
export async function createNewModule(
  format: 0 | 1 | 2 | 3,
  numChannels: number,
  numPatterns: number,
): Promise<boolean> {
  const m = await getModule();
  return m._osl_create_new(format, numChannels, numPatterns) === 1;
}

/** Free the currently loaded module */
export async function destroyModule(): Promise<void> {
  const m = await getModule();
  m._osl_destroy();
}

// ─── Metadata ──────────────────────────────────────────────────────────────

export async function getModuleInfo(): Promise<ModuleInfo> {
  const m = await getModule();
  const ptr = m._osl_get_info_json();
  const json = m.UTF8ToString(ptr);
  return JSON.parse(json);
}

export async function getInstrumentNames(): Promise<string[]> {
  const m = await getModule();
  const ptr = m._osl_get_instrument_names_json();
  return JSON.parse(m.UTF8ToString(ptr));
}

/** The sample (1-based) instrument `instrIdx` plays on grid C-4; 0 for none. Module without instruments: the same index. */
export async function getInstrumentSample(instrIdx: number): Promise<number> {
  const m = await getModule();
  return m._osl_get_instrument_sample(instrIdx);
}

export async function getSampleNames(): Promise<string[]> {
  const m = await getModule();
  const ptr = m._osl_get_sample_names_json();
  return JSON.parse(m.UTF8ToString(ptr));
}

/**
 * Name the editor's instrument `idx` (1-based); the soundlib picks the name the editor shows (instrument or sample).
 * `name` holds one byte per character (capInstrumentName). True when the module changed.
 */
export async function setInstrumentName(idx: number, name: string): Promise<boolean> {
  const m = await getModule();
  const ptr = m._malloc(name.length + 1);
  for (let i = 0; i < name.length; i++) m.HEAPU8[ptr + i] = name.charCodeAt(i);
  m.HEAPU8[ptr + name.length] = 0;
  const changed = m._osl_set_instrument_name(idx, ptr) !== 0;
  m._free(ptr);
  return changed;
}

// ─── Pattern read/write ────────────────────────────────────────────────────

export async function getNumPatterns(): Promise<number> {
  const m = await getModule();
  return m._osl_get_num_patterns();
}

export async function getNumChannels(): Promise<number> {
  const m = await getModule();
  return m._osl_get_num_channels();
}

export async function getNumOrders(): Promise<number> {
  const m = await getModule();
  return m._osl_get_num_orders();
}

export async function getOrderPattern(order: number): Promise<number> {
  const m = await getModule();
  return m._osl_get_order_pattern(order);
}

export async function setOrderPattern(order: number, pattern: number): Promise<void> {
  const m = await getModule();
  m._osl_set_order(order, pattern);
}

export async function getPatternNumRows(pattern: number): Promise<number> {
  const m = await getModule();
  return m._osl_get_pattern_num_rows(pattern);
}

// ─── MIDI macro config (Zxx / Symphonie DSP) ──────────────────────────────

/** effTyp value used in TrackerCell to mark a Symphonie DSP effect. */
export const DSP_EFFECT_MARKER = 0x50;

/** Get MIDI macro string (Zxx) at index 0-127. Empty string = unused slot. */
export async function getMidiMacroString(idx: number): Promise<string> {
  const m = await getModule();
  const ptr = m._osl_get_midi_macro_string(idx);
  return m.UTF8ToString(ptr);
}

/** Set MIDI macro string (Zxx) at index 0-127. */
export async function setMidiMacroString(idx: number, str: string): Promise<void> {
  const m = await getModule();
  const len = m.lengthBytesUTF8(str) + 1;
  const ptr = m._malloc(len);
  m.stringToUTF8(str, ptr, len);
  m._osl_set_midi_macro_string(idx, ptr);
  m._free(ptr);
}

/**
 * Parse a Symphonie DSP Echo macro string.
 * Format: "F0F080xx F0F081yy F0F082zz" (case-insensitive).
 * Returns null if the string is not a Symphonie DSP macro.
 */
export function parseSymphonieDSPMacro(
  macro: string,
): { type: number; bufLen: number; feedback: number } | null {
  const m = macro.trim().replace(/\s+/g, ' ');
  const match = m.match(
    /^F0F080([0-9A-F]{2})\s+F0F081([0-9A-F]{2})\s+F0F082([0-9A-F]{2})$/i,
  );
  if (!match) return null;
  return {
    type:     parseInt(match[1], 16),
    bufLen:   parseInt(match[2], 16),
    feedback: parseInt(match[3], 16),
  };
}

/** Build a Symphonie DSP Echo macro string from parameters. */
export function buildSymphonieDSPMacro(
  type: number,
  bufLen: number,
  feedback: number,
): string {
  const h = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `F0F080${h(type & 0xFF)} F0F081${h(bufLen & 0xFF)} F0F082${h(feedback & 0xFF)}`;
}

/**
 * Read all cells from a pattern as a flat array.
 * Returns [rows][channels] of PatternCell.
 */
export async function getPatternData(pattern: number): Promise<PatternCell[][]> {
  const m = await getModule();
  const numRows = m._osl_get_pattern_num_rows(pattern);
  const numChannels = m._osl_get_num_channels();
  const ptr = m._osl_get_pattern_data(pattern);

  if (!ptr || numRows === 0) return [];

  const buf = new Uint8Array(m.HEAPU8.buffer, ptr, numRows * numChannels * 6);
  const rows: PatternCell[][] = [];

  let offset = 0;
  for (let r = 0; r < numRows; r++) {
    const row: PatternCell[] = [];
    for (let c = 0; c < numChannels; c++) {
      row.push({
        note: buf[offset],
        instrument: buf[offset + 1],
        volcmd: buf[offset + 2],
        vol: buf[offset + 3],
        command: buf[offset + 4],
        param: buf[offset + 5],
      });
      offset += 6;
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Write a single cell in a pattern.
 */
export async function setPatternCell(
  pattern: number, row: number, channel: number,
  cell: PatternCell,
): Promise<void> {
  const m = await getModule();
  m._osl_set_pattern_cell(
    pattern, row, channel,
    cell.note, cell.instrument,
    cell.volcmd, cell.vol,
    cell.command, cell.param,
  );
}

export async function resizePattern(pattern: number, newRows: number): Promise<boolean> {
  const m = await getModule();
  return m._osl_resize_pattern(pattern, newRows) === 1;
}

export async function addPattern(numRows: number): Promise<number> {
  const m = await getModule();
  return m._osl_add_pattern(numRows);
}

/** Set the channel count; surviving channels keep their cells, added ones start empty. */
export async function setNumChannels(numChannels: number): Promise<boolean> {
  const m = await getModule();
  return m._osl_set_num_channels(numChannels) === 1;
}

/** Set the number of pattern slots; trailing patterns are dropped, added slots are empty. */
export async function setNumPatterns(numPatterns: number): Promise<void> {
  const m = await getModule();
  m._osl_set_num_patterns(numPatterns);
}

/** Set the order list length; entries past the end are dropped. */
export async function setNumOrders(numOrders: number): Promise<void> {
  const m = await getModule();
  m._osl_set_num_orders(numOrders);
}

// ─── Speed / Tempo ─────────────────────────────────────────────────────────

export async function setInitialSpeed(speed: number): Promise<void> {
  const m = await getModule();
  m._osl_set_initial_speed(speed);
}

export async function setInitialTempo(tempo: number): Promise<void> {
  const m = await getModule();
  m._osl_set_initial_tempo(tempo);
}

/** Set the song's sample pre-amp (48 is the soundlib default); saved in the module. */
export async function setSamplePreAmp(preAmp: number): Promise<void> {
  const m = await getModule();
  m._osl_set_sample_preamp(preAmp);
}

// ─── Sample data ───────────────────────────────────────────────────────────

export async function getSampleInfo(sampleIndex: number): Promise<SampleInfo> {
  const m = await getModule();
  const ptr = m._osl_get_sample_info_json(sampleIndex);
  return JSON.parse(m.UTF8ToString(ptr));
}

/**
 * Get raw sample PCM data as a typed array.
 * 8-bit samples return Int8Array, 16-bit return Int16Array.
 */
export async function getSampleData(sampleIndex: number): Promise<{
  data: Int8Array | Int16Array;
  info: SampleInfo;
}> {
  const m = await getModule();
  const infoPtr = m._osl_get_sample_info_json(sampleIndex);
  const info: SampleInfo = JSON.parse(m.UTF8ToString(infoPtr));

  const size = m._osl_get_sample_data_size(sampleIndex);
  const dataPtr = m._osl_get_sample_data(sampleIndex);

  if (!dataPtr || size === 0) {
    return { data: new Int8Array(0), info };
  }

  if (info.is16Bit) {
    const srcView = new Int16Array(m.HEAPU8.buffer, dataPtr, size / 2);
    return { data: Int16Array.from(srcView), info };
  } else {
    const srcView = new Int8Array(m.HEAPU8.buffer, dataPtr, size);
    return { data: Int8Array.from(srcView), info };
  }
}

/**
 * Replace sample PCM data.
 */
export async function setSampleData(
  sampleIndex: number,
  data: Int8Array | Int16Array,
  c5Speed: number,
  stereo = false,
): Promise<boolean> {
  const m = await getModule();
  const is16Bit = data instanceof Int16Array;
  const byteSize = data.byteLength;
  const numFrames = is16Bit
    ? data.length / (stereo ? 2 : 1)
    : data.length / (stereo ? 2 : 1);

  const ptr = m._malloc(byteSize);
  new Uint8Array(m.HEAPU8.buffer, ptr, byteSize).set(new Uint8Array(data.buffer, data.byteOffset, byteSize));

  const result = m._osl_set_sample_data(
    sampleIndex, ptr, numFrames,
    is16Bit ? 16 : 8,
    stereo ? 2 : 1,
    c5Speed,
  );
  m._free(ptr);
  return result === 1;
}

/**
 * Set a sample's loop in place; the PCM stays. Points are frames of the sample;
 * an end at or before the start loops to the end of the sample.
 * loopType: 'off' | 'forward' | 'pingpong'.
 */
export async function setSampleLoop(
  sampleIndex: number,
  loopStart: number,
  loopEnd: number,
  loopType: 'off' | 'forward' | 'pingpong',
): Promise<boolean> {
  const m = await getModule();
  const type = loopType === 'off' ? 0 : loopType === 'pingpong' ? 2 : 1;
  const start = Math.max(0, Math.round(loopStart));
  let end = Math.max(0, Math.round(loopEnd));
  // SampleConfig reads end <= start as "to the end of the sample" (0/0 = whole sample); the soundlib needs a real end.
  if (type !== 0 && end <= start) end = (await getSampleInfo(sampleIndex)).length;
  return m._osl_set_sample_loop(sampleIndex, start, end, type) === 1;
}

/**
 * Turn the loaded MOD into an XM in memory (osl_change_mod_type): a MOD stores no
 * sample rate, an XM plays 16-bit samples at any rate at their pitch. Each sample
 * keeps its MOD pitch. Returns false for any other conversion.
 */
export async function changeModTypeToXm(): Promise<boolean> {
  const m = await getModule();
  return typeof m._osl_change_mod_type === 'function' && m._osl_change_mod_type(1) === 1;
}

/**
 * Save a MOD turned XM (changeModTypeToXm) for the player, at the MOD's channel panning: an XM has
 * none, so the bridge writes one sample copy per channel pan. Plain XM save without that export.
 */
export async function saveXmModPanned(): Promise<ArrayBuffer | null> {
  const m = await getModule();
  if (typeof m._osl_save_xm_mod_panned !== 'function') return saveModule('xm');
  return m._osl_save_xm_mod_panned() ? takeSaveBuffer(m) : null;
}

/**
 * The sample number that holds the audio of the editor's instrument `id`, made when it does not exist
 * yet (new ones start empty): the id itself in a module without instruments, a sample of its own on the
 * whole keyboard in an XM/IT with instruments. 0 past the format's limit, or when it plays no plain sample.
 */
export async function ensureInstrument(id: number): Promise<number> {
  const m = await getModule();
  return m._osl_ensure_instrument(id);
}

/** Whether instrument `id` holds audio in the module, on any key or in an unmapped sample. */
export async function instrumentHasAudio(id: number): Promise<boolean> {
  const m = await getModule();
  return m._osl_instrument_has_audio(id) === 1;
}

/** Empty an instrument ensureInstrument made: its sample's data and name, and in an XM/IT the instrument itself. */
export async function clearInstrument(id: number): Promise<boolean> {
  const m = await getModule();
  return m._osl_clear_instrument(id) === 1;
}

// ─── Save / Export ─────────────────────────────────────────────────────────

/**
 * Save the currently loaded module to a format.
 * Returns the file data as an ArrayBuffer, or null on failure.
 */
export async function saveModule(format: SaveFormat): Promise<ArrayBuffer | null> {
  const m = await getModule();

  let ok: number;
  switch (format) {
    case 'mod': ok = m._osl_save_mod(); break;
    case 'xm':  ok = m._osl_save_xm(); break;
    case 'it':  ok = m._osl_save_it(); break;
    case 's3m': ok = m._osl_save_s3m(); break;
    default: return null;
  }

  return ok ? takeSaveBuffer(m) : null;
}

/** Copy the save buffer out of the WASM heap and free it. */
function takeSaveBuffer(m: WasmModule): ArrayBuffer | null {
  const bufPtr = m._osl_get_save_buffer();
  const bufSize = m._osl_get_save_buffer_size();
  if (!bufPtr || bufSize === 0) return null;
  const result = new ArrayBuffer(bufSize);
  new Uint8Array(result).set(new Uint8Array(m.HEAPU8.buffer, bufPtr, bufSize));
  m._osl_free_save_buffer();
  return result;
}

export type SampleFileFormat = 'iff8svx' | 'raw8';

/**
 * Write one 8-bit signed mono sample as a standalone file with OpenMPT's own
 * sample writers (SaveIFFSample / SaveRAWSample). A loop is stored in the 8SVX
 * VHDR when loopEnd > loopStart (frames). The loaded module is not touched.
 */
export async function saveSample8(
  pcm: Int8Array,
  sampleRate: number,
  format: SampleFileFormat,
  loopStart = 0,
  loopEnd = 0,
): Promise<ArrayBuffer | null> {
  const m = await getModule();
  const ptr = m._malloc(Math.max(1, pcm.length));
  new Int8Array(m.HEAPU8.buffer, ptr, pcm.length).set(pcm);
  const ok = m._osl_save_sample8(ptr, pcm.length, Math.round(sampleRate), Math.round(loopStart), Math.round(loopEnd), format === 'iff8svx' ? 0 : 1);
  m._free(ptr);
  return ok ? takeSaveBuffer(m) : null;
}

// ─── Order list helpers ────────────────────────────────────────────────────

export async function getOrderList(): Promise<number[]> {
  const m = await getModule();
  const numOrders = m._osl_get_num_orders();
  const orders: number[] = [];
  for (let i = 0; i < numOrders; i++) {
    orders.push(m._osl_get_order_pattern(i));
  }
  return orders;
}
