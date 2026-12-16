/**
 * Reads the AMB-1 engine's parameter table and pieces out of Fm1Amb.wasm.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */

export interface Fm1AmbWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
  /** Value labels from en_param_text, only for short ranges whose text is not the plain number */
  choices?: string[];
}

export interface Fm1AmbPiece {
  name: string;
  params: number[];
}

export interface Fm1AmbWasmData {
  params: Fm1AmbWasmParam[];
  pieces: Fm1AmbPiece[];
  index: { tempo: number; root: number; mode: number };
  paramText(i: number, v: number): string;
}

interface Fm1AmbModule {
  _fm1amb_create(sampleRate: number): number;
  _fm1amb_num_params(): number;
  _fm1amb_param_name(i: number): number;
  _fm1amb_param_min(i: number): number;
  _fm1amb_param_max(i: number): number;
  _fm1amb_param_default(i: number): number;
  _fm1amb_param_text(i: number, v: number): number;
  _fm1amb_param_index(which: number): number;
  _fm1amb_num_pieces(): number;
  _fm1amb_piece_name(i: number): number;
  _fm1amb_piece_param(i: number, p: number): number;
  UTF8ToString(ptr: number): string;
}

type Fm1AmbFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<Fm1AmbModule>;

const CHOICE_RANGE = 32;

export async function readFm1AmbWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<Fm1AmbWasmData> {
  const factory = new Function(`${jsCode}\nreturn createFm1Amb;`)() as Fm1AmbFactory;
  const m = await factory({ wasmBinary });
  if (m._fm1amb_create(44100) !== 0) throw new Error('fm1amb_create failed');
  const paramText = (i: number, v: number): string => m.UTF8ToString(m._fm1amb_param_text(i, v));
  const n = m._fm1amb_num_params();
  const params: Fm1AmbWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    const min = m._fm1amb_param_min(i);
    const max = m._fm1amb_param_max(i);
    const param: Fm1AmbWasmParam = { name: m.UTF8ToString(m._fm1amb_param_name(i)), min, max, def: m._fm1amb_param_default(i) };
    if (max - min < CHOICE_RANGE) {
      const labels: string[] = [];
      for (let v = min; v <= max; v++) labels.push(paramText(i, v));
      if (labels.some((t, k) => t.trim() !== String(min + k))) param.choices = labels;
    }
    params.push(param);
  }
  const pieces: Fm1AmbPiece[] = [];
  for (let p = 0; p < m._fm1amb_num_pieces(); p++) {
    const values: number[] = [];
    for (let i = 0; i < n; i++) values.push(m._fm1amb_piece_param(p, i));
    pieces.push({ name: m.UTF8ToString(m._fm1amb_piece_name(p)), params: values });
  }
  const ix = (w: number) => m._fm1amb_param_index(w);
  return { params, pieces, index: { tempo: ix(0), root: ix(1), mode: ix(2) }, paramText };
}

let browserData: Promise<Fm1AmbWasmData> | null = null;

/** Cached; one module instance on the main thread for the editor's table */
export function loadFm1AmbWasmData(): Promise<Fm1AmbWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}fm1amb/Fm1Amb.js`).then(r => r.text()),
      fetch(`${baseUrl}fm1amb/Fm1Amb.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readFm1AmbWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
