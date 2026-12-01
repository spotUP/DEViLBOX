import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Loads public/setbfree the way SetBfree.worklet.js does (new Function + wasmBinary) and checks
// that PARAM_PERC_HARMONIC reaches the engine with the app meaning 0 = 2nd, 1 = 3rd.

interface SetBfreeModule {
  _malloc(n: number): number;
  _setbfree_create(rate: number): number;
  _setbfree_set_param(s: number, id: number, v: number): void;
  _setbfree_set_drawbar(s: number, manual: number, drawbar: number, v: number): void;
  _setbfree_note_on(s: number, note: number, vel: number): void;
  _setbfree_process(s: number, l: number, r: number, n: number): void;
}

const dir = resolve(__dirname, '../../../../public/setbfree');
const RATE = 48000;

async function loadModule(): Promise<{ mod: SetBfreeModule; memory: () => ArrayBuffer }> {
  const jsCode = readFileSync(resolve(dir, 'SetBfree.js'), 'utf8');
  const wasmBinary = readFileSync(resolve(dir, 'SetBfree.wasm'));
  let memory: WebAssembly.Memory | undefined;
  const create = new Function(`${jsCode}; return createSetBfree;`)() as (arg: object) => Promise<SetBfreeModule>;
  // Grab the exported memory so the test does not depend on HEAPF32 being exported.
  const origInstantiate = WebAssembly.instantiate;
  const wrapped = async (bytes: BufferSource, imports?: WebAssembly.Imports) => {
    const res = await origInstantiate(bytes, imports);
    memory = Object.values(res.instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
    return res;
  };
  WebAssembly.instantiate = wrapped as unknown as typeof WebAssembly.instantiate;
  try {
    const mod = await create({ wasmBinary });
    return { mod, memory: () => memory!.buffer };
  } finally {
    WebAssembly.instantiate = origInstantiate;
  }
}

/** Rising zero crossings per second of a percussion-only note. */
async function percPitch(harmonic: 0 | 1): Promise<number> {
  const { mod, memory } = await loadModule();
  const s = mod._setbfree_create(RATE);
  for (let d = 0; d < 9; d++) mod._setbfree_set_drawbar(s, 0, d, 0);
  mod._setbfree_set_param(s, 27, 1); // perc on
  mod._setbfree_set_param(s, 28, 1); // normal volume
  mod._setbfree_set_param(s, 29, 0); // slow decay
  mod._setbfree_set_param(s, 30, harmonic);
  mod._setbfree_set_param(s, 31, 0); // vibrato off
  mod._setbfree_set_param(s, 34, 1); // leslie stop
  mod._setbfree_set_param(s, 38, 0); // reverb off
  mod._setbfree_set_param(s, 40, 0); // key click off
  const N = 512;
  const l = mod._malloc(N * 4);
  const r = mod._malloc(N * 4);
  // tonegen.c arms the percussion envelope only after a fragment with no keys down.
  for (let w = 0; w < 4; w++) mod._setbfree_process(s, l, r, N);
  mod._setbfree_note_on(s, 57, 127); // A3, 220 Hz
  const out: number[] = [];
  for (let b = 0; b < 24; b++) {
    mod._setbfree_process(s, l, r, N);
    if (b >= 2) out.push(...new Float32Array(memory(), l, N));
  }
  expect(Math.max(...out.map(Math.abs))).toBeGreaterThan(1e-3);
  let rises = 0;
  for (let i = 1; i < out.length; i++) if (out[i - 1] <= 0 && out[i] > 0) rises++;
  return (rises * RATE) / out.length;
}

describe('setBfree WASM percussion harmonic', () => {
  it('0 sounds the 2nd harmonic (440 Hz), 1 the 3rd (660 Hz) of A3', async () => {
    const second = await percPitch(0);
    const third = await percPitch(1);
    expect(second).toBeGreaterThan(400);
    expect(second).toBeLessThan(500);
    expect(third).toBeGreaterThan(620);
    expect(third).toBeLessThan(700);
  });
});
