/**
 * Reads the DUBPLATE engine's parameter table and pieces out of Dubplate.wasm.
 * One path for the editor (fetch) and the tests (fs): the caller supplies the module JS text and the wasm bytes.
 */

export interface DubplateWasmParam {
  name: string;
  min: number;
  max: number;
  def: number;
  /** Value labels from en_param_text, only for short ranges whose text is not the plain number */
  choices?: string[];
}

export interface DubplatePiece {
  /** "Style / Piece" */
  name: string;
  params: number[];
  pool: number;
}

export interface DubplateWasmData {
  params: DubplateWasmParam[];
  pieces: DubplatePiece[];
  paramText(i: number, v: number): string;
}

interface DubplateModule {
  _dubplate_create(sampleRate: number): number;
  _dubplate_num_params(): number;
  _dubplate_param_name(i: number): number;
  _dubplate_param_min(i: number): number;
  _dubplate_param_max(i: number): number;
  _dubplate_param_default(i: number): number;
  _dubplate_param_text(i: number, v: number): number;
  _dubplate_num_styles(): number;
  _dubplate_num_pieces(): number;
  _dubplate_style_name(g: number): number;
  _dubplate_piece_name(g: number, i: number): number;
  _dubplate_piece_param(g: number, i: number, p: number): number;
  _dubplate_piece_pool(g: number, i: number): number;
  UTF8ToString(ptr: number): string;
}

type DubplateFactory = (opts: { wasmBinary: ArrayBuffer | Uint8Array }) => Promise<DubplateModule>;

const CHOICE_RANGE = 32;

export async function readDubplateWasmData(jsCode: string, wasmBinary: ArrayBuffer | Uint8Array): Promise<DubplateWasmData> {
  const factory = new Function(`${jsCode}\nreturn createDubplate;`)() as DubplateFactory;
  const m = await factory({ wasmBinary });
  if (m._dubplate_create(44100) !== 0) throw new Error('dubplate_create failed');
  const paramText = (i: number, v: number): string => m.UTF8ToString(m._dubplate_param_text(i, v));
  const n = m._dubplate_num_params();
  const params: DubplateWasmParam[] = [];
  for (let i = 0; i < n; i++) {
    const min = m._dubplate_param_min(i);
    const max = m._dubplate_param_max(i);
    const param: DubplateWasmParam = { name: m.UTF8ToString(m._dubplate_param_name(i)), min, max, def: m._dubplate_param_default(i) };
    if (max - min < CHOICE_RANGE) {
      const labels: string[] = [];
      for (let v = min; v <= max; v++) labels.push(paramText(i, v));
      if (labels.some((t, k) => t.trim() !== String(min + k))) param.choices = labels;
    }
    params.push(param);
  }
  const pieces: DubplatePiece[] = [];
  for (let g = 0; g < m._dubplate_num_styles(); g++) {
    const style = m.UTF8ToString(m._dubplate_style_name(g));
    for (let p = 0; p < m._dubplate_num_pieces(); p++) {
      const values: number[] = [];
      for (let i = 0; i < n; i++) values.push(m._dubplate_piece_param(g, p, i));
      pieces.push({ name: `${style} / ${m.UTF8ToString(m._dubplate_piece_name(g, p))}`, params: values, pool: m._dubplate_piece_pool(g, p) });
    }
  }
  return { params, pieces, paramText };
}

let browserData: Promise<DubplateWasmData> | null = null;

/** Cached; one module instance on the main thread for the editor's table */
export function loadDubplateWasmData(): Promise<DubplateWasmData> {
  if (!browserData) {
    const baseUrl = import.meta.env.BASE_URL || '/';
    browserData = Promise.all([
      fetch(`${baseUrl}dubplate/Dubplate.js`).then(r => r.text()),
      fetch(`${baseUrl}dubplate/Dubplate.wasm`).then(r => r.arrayBuffer()),
    ]).then(([js, wasm]) => readDubplateWasmData(js, wasm));
    browserData.catch(() => { browserData = null; });
  }
  return browserData;
}
