// @vitest-environment node
/** Drive, percussion gain, brake, rotor speeds, output and swell of the organ changed nothing: the engine had no such parameter. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Organ {
  _malloc(n: number): number;
  _setbfree_create(rate: number): number;
  _setbfree_set_param(s: number, id: number, v: number): void;
  _setbfree_note_on(s: number, note: number, vel: number): void;
  _setbfree_process(s: number, l: number, r: number, n: number): void;
}
const dir = resolve(__dirname, '../../../../public/setbfree');

async function render(params: Array<[number, number]>): Promise<Float32Array> {
  const create = new Function(`${readFileSync(resolve(dir, 'SetBfree.js'), 'utf8')}; return createSetBfree;`)() as (arg: object) => Promise<Organ>;
  let memory: WebAssembly.Memory | undefined;
  const original = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (bytes: BufferSource, imports?: WebAssembly.Imports) => {
    const res = await original(bytes, imports);
    memory = Object.values(res.instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
    return res;
  }) as unknown as typeof WebAssembly.instantiate;
  let mod: Organ;
  try { mod = await create({ wasmBinary: readFileSync(resolve(dir, 'SetBfree.wasm')) }); } finally { WebAssembly.instantiate = original; }
  const s = mod._setbfree_create(48000);
  for (const [id, v] of params) mod._setbfree_set_param(s, id, v);
  const N = 512, blocks = 120;
  const l = mod._malloc(N * 4), r = mod._malloc(N * 4);
  for (let w = 0; w < 4; w++) mod._setbfree_process(s, l, r, N);
  mod._setbfree_note_on(s, 60, 100);
  const out = new Float32Array(N * blocks);
  for (let b = 0; b < blocks; b++) { mod._setbfree_process(s, l, r, N); out.set(new Float32Array(memory!.buffer, l, N), b * N); }
  return out;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const change = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / rms(a);

const VIBRATO: Array<[number, number]> = [[31, 5], [32, 1]];
const CASES: Array<[string, Array<[number, number]>, number, number, number]> = [
  ['drive', [], 35, 0, 1],
  ['drive character', [[35, 1]], 43, 0, 1],
  ['percussion gain', [[27, 1], [28, 1]], 44, 4, 11],
  ['vibrato speed', VIBRATO, 45, 5, 12],
  ['rotary brake', [[34, 2]], 46, 0, 1],
  ['horn slow speed', [[34, 0]], 47, 40, 200],
  ['horn fast speed', [[34, 2]], 48, 400, 900],
  ['horn run-up', [[34, 2]], 49, 0.1, 2],
  ['drum slow speed', [[34, 0]], 50, 36, 100],
  ['drum fast speed', [[34, 2]], 51, 100, 600],
  ['drum run-up', [[34, 2]], 52, 0.5, 10],
  ['output level', [], 53, 0.4, 0.8],
  ['swell pedal', [], 54, 0.3, 1],
];

describe('organ controls', () => {
  it('two renders of the same settings are the same', async () => {
    expect(change(await render([]), await render([]))).toBeLessThan(1e-4);
  });
  it.each(CASES)('%s changes the sound', async (_name, base, id, a, b) => {
    expect(change(await render([...base, [id, a]]), await render([...base, [id, b]]))).toBeGreaterThan(0.01);
  });
  it('keeps the sound at the default output level, swell and percussion gain', async () => {
    expect(change(await render([]), await render([[44, 11], [53, 0.8], [54, 1]]))).toBeLessThan(1e-3);
  });
  it('vibrato comes back after Off, and drive is not a jump in level', async () => {
    expect(change(await render(VIBRATO), await render([...VIBRATO, [31, 0], [31, 5]]))).toBeLessThan(1e-3);
    const db = 20 * Math.log10(rms(await render([[35, 1]])) / rms(await render([[35, 0]])));
    expect(Math.abs(db)).toBeLessThan(12);
  });
});
