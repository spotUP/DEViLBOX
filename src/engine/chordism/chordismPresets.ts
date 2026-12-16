/**
 * Reads the factory presets (and the engine's own param table) out of Chordism.wasm.
 * One path for the editor (fetch) and the test (fs): the caller supplies the module JS text and the wasm bytes.
 */

export interface ChordismPreset {
  name: string;
  values: number[];
}

export interface ChordismWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
}

export interface ChordismWasmData {
  params: ChordismWasmParam[];
  presets: ChordismPreset[];
}

interface ChordismModule {
  _chordism_create(sampleRate: number): number;
  _chordism_get_num_params(): number;
  _chordism_param_name(i: number): number;
  _chordism_param_min(i: number): number;
  _chordism_param_max(i: number): number;
  _chordism_param_default(i: number): number;
  _chordism_get_num_presets(): number;
  _chordism_preset_name(i: number): number;
  _chordism_load_preset(i: number): void;
  _chordism_get_param(i: number): number;
  UTF8ToString(ptr: number): string;
}

type ChordismFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<ChordismModule>;

export async function readChordismWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<ChordismWasmData> {
  const factory = new Function(`${jsCode}\nreturn createChordism;`)() as ChordismFactory;
  const m = await factory({ wasmBinary });
  if (m._chordism_create(48000) !== 0) throw new Error('chordism_create failed');
  const n = m._chordism_get_num_params();
  const params: ChordismWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    params.push({
      name: m.UTF8ToString(m._chordism_param_name(i)),
      min: m._chordism_param_min(i),
      max: m._chordism_param_max(i),
      def: m._chordism_param_default(i),
    });
  }
  const presets: ChordismPreset[] = [];
  for (let p = 0; p < m._chordism_get_num_presets(); p++) {
    m._chordism_load_preset(p);
    const values: number[] = [];
    for (let i = 0; i < n; i++) values.push(m._chordism_get_param(i));
    presets.push({ name: m.UTF8ToString(m._chordism_preset_name(p)), values });
  }
  return { params, presets };
}

let browserData: Promise<ChordismWasmData> | null = null;

/** Cached; the editor's preset list */
export function loadChordismWasmData(): Promise<ChordismWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}chordism/Chordism.js`).then(r => r.text()),
      fetch(`${baseUrl}chordism/Chordism.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readChordismWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
