/** The shipped UI builds of the JUCE plug-ins: a value handed in is read back and drawn, a turned control is reported.
 *  UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';

type Exports = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string | null, types: string[], args: unknown[]) => number;
};
const win = window as unknown as Record<string, unknown>;
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');

async function load(file: string, factory: string): Promise<Exports> {
  const source = readFileSync(resolve(ROOT, `${file}.js`), 'utf8');
  const create = new Function(`${source}\nreturn ${factory};`)() as (options: object) => Promise<Exports>;
  return create({ wasmBinary: readFileSync(resolve(ROOT, `${file}.wasm`)), print: () => {}, printErr: () => {} });
}

/** Paints a few frames and returns the picture. */
function picture(m: Exports, prefix: string): Uint8Array {
  for (let i = 0; i < 3; i++) m[`_${prefix}_ui_tick`]();
  const start = m[`_${prefix}_ui_get_fb`]();
  return m.HEAPU8.slice(start, start + m[`_${prefix}_ui_get_width`]() * m[`_${prefix}_ui_get_height`]() * 4);
}
const changedPixels = (a: Uint8Array, b: Uint8Array) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++;
  return n;
};

describe('Helm', () => {
  it('reads back and draws a value that was set', async () => {
    const m = await load('helm/HelmUI', 'createHelmUIModule');
    m._helm_ui_init();
    const before = picture(m, 'helm');
    expect(changedPixels(before, picture(m, 'helm'))).toBe(0);
    const cutoff = HELM_UI_PARAM_NAMES.indexOf('cutoff');
    const reported: number[] = [];
    win._helmUIParamCallback = (index: number) => reported.push(index);
    m._helm_ui_set_param(cutoff, 0.25);
    expect(m._helm_ui_get_param(cutoff)).toBeCloseTo(0.25, 5);
    expect(changedPixels(before, picture(m, 'helm'))).toBeGreaterThan(50);
    expect(reported).toEqual([]);
  }, 60000);
});
