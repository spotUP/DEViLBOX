/**
 * Reads the LOAF BREAKER parameter table and presets (one per break in the bank) out of LoafBreaker.wasm.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */

export interface LoafBreakerWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
}

export interface LoafBreakerPreset {
  /** The break's name in the bank */
  name: string;
  params: number[];
}

export interface LoafBreakerWasmData {
  params: LoafBreakerWasmParam[];
  presets: LoafBreakerPreset[];
  paramText(i: number, v: number): string;
}

interface LoafBreakerModule {
  _loafbreaker_create(sampleRate: number): number;
  _loafbreaker_num_params(): number;
  _loafbreaker_param_name(i: number): number;
  _loafbreaker_param_min(i: number): number;
  _loafbreaker_param_max(i: number): number;
  _loafbreaker_param_default(i: number): number;
  _loafbreaker_param_text(i: number, v: number): number;
  _loafbreaker_num_presets(): number;
  _loafbreaker_preset_name(b: number): number;
  _loafbreaker_preset_param(b: number, p: number): number;
  UTF8ToString(ptr: number): string;
}

type LoafBreakerFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<LoafBreakerModule>;

export async function readLoafBreakerWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<LoafBreakerWasmData> {
  const factory = new Function(`${jsCode}\nreturn createLoafBreaker;`)() as LoafBreakerFactory;
  const m = await factory({ wasmBinary });
  if (m._loafbreaker_create(44100) !== 0) throw new Error('loafbreaker_create failed');
  const paramText = (i: number, v: number): string => m.UTF8ToString(m._loafbreaker_param_text(i, v));
  const n = m._loafbreaker_num_params();
  const params: LoafBreakerWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    params.push({
      name: m.UTF8ToString(m._loafbreaker_param_name(i)),
      min: m._loafbreaker_param_min(i),
      max: m._loafbreaker_param_max(i),
      def: m._loafbreaker_param_default(i),
    });
  }
  const presets: LoafBreakerPreset[] = [];
  for (let b = 0; b < m._loafbreaker_num_presets(); b++) {
    const values: number[] = [];
    for (let i = 0; i < n; i++) values.push(m._loafbreaker_preset_param(b, i));
    presets.push({ name: m.UTF8ToString(m._loafbreaker_preset_name(b)), params: values });
  }
  return { params, presets, paramText };
}

let browserData: Promise<LoafBreakerWasmData> | null = null;

/** Cached; one module instance on the main thread for the editor's table */
export function loadLoafBreakerWasmData(): Promise<LoafBreakerWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}loafbreaker/LoafBreaker.js`).then(r => r.text()),
      fetch(`${baseUrl}loafbreaker/LoafBreaker.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readLoafBreakerWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
