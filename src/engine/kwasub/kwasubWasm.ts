/**
 * Reads the K-WASUB engine's parameter table and factory presets out of KWasub.wasm.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */

export interface KWasubWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
  /** Value labels from kwasub_param_text, only for short ranges whose text is not the plain number */
  choices?: string[];
}

export interface KWasubPreset {
  /** "Style / Name" */
  name: string;
  params: number[];
}

export interface KWasubWasmData {
  params: KWasubWasmParam[];
  presets: KWasubPreset[];
  paramText(i: number, v: number): string;
}

interface KWasubModule {
  _kwasub_create(sampleRate: number): number;
  _kwasub_num_params(): number;
  _kwasub_param_name(i: number): number;
  _kwasub_param_min(i: number): number;
  _kwasub_param_max(i: number): number;
  _kwasub_param_default(i: number): number;
  _kwasub_param_text(i: number, v: number): number;
  _kwasub_num_presets(): number;
  _kwasub_preset_name(k: number): number;
  _kwasub_preset_param(k: number, p: number): number;
  _kwasub_preset_style(k: number): number;
  _kwasub_style_name(s: number): number;
  UTF8ToString(ptr: number): string;
}

type KWasubFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<KWasubModule>;

const CHOICE_RANGE = 32;

export async function readKWasubWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<KWasubWasmData> {
  const factory = new Function(`${jsCode}\nreturn createKWasub;`)() as KWasubFactory;
  const m = await factory({ wasmBinary });
  if (m._kwasub_create(44100) !== 0) throw new Error('kwasub_create failed');
  const paramText = (i: number, v: number): string => m.UTF8ToString(m._kwasub_param_text(i, v));
  const n = m._kwasub_num_params();
  const params: KWasubWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    const min = m._kwasub_param_min(i);
    const max = m._kwasub_param_max(i);
    const param: KWasubWasmParam = { name: m.UTF8ToString(m._kwasub_param_name(i)), min, max, def: m._kwasub_param_default(i) };
    if (max - min < CHOICE_RANGE) {
      const labels: string[] = [];
      for (let v = min; v <= max; v++) labels.push(paramText(i, v));
      if (labels.some((t, k) => t.trim() !== String(min + k))) param.choices = labels;
    }
    params.push(param);
  }
  const presets: KWasubPreset[] = [];
  for (let k = 0; k < m._kwasub_num_presets(); k++) {
    const values: number[] = [];
    for (let i = 0; i < n; i++) values.push(m._kwasub_preset_param(k, i));
    const style = m.UTF8ToString(m._kwasub_style_name(m._kwasub_preset_style(k)));
    presets.push({ name: `${style} / ${m.UTF8ToString(m._kwasub_preset_name(k))}`, params: values });
  }
  return { params, presets, paramText };
}

let browserData: Promise<KWasubWasmData> | null = null;

/** Cached; one module instance on the main thread for the editor's table */
export function loadKWasubWasmData(): Promise<KWasubWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}kwasub/KWasub.js`).then(r => r.text()),
      fetch(`${baseUrl}kwasub/KWasub.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readKWasubWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
