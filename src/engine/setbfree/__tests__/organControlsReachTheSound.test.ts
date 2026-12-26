// @vitest-environment node
/**
 * Drive, percussion gain, brake, rotor speeds, output and swell of the organ changed nothing: the engine had no such parameter.
 * The lower and pedal drawbars and the lower vibrato changed nothing either: every note went to the upper manual.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Organ {
  _malloc(n: number): number;
  _setbfree_create(rate: number): number;
  _setbfree_set_param(s: number, id: number, v: number): void;
  _setbfree_note_on(s: number, note: number, vel: number): void;
  _setbfree_note_off(s: number, note: number): void;
  _setbfree_all_notes_off(s: number): void;
  _setbfree_process(s: number, l: number, r: number, n: number): void;
}
const dir = resolve(__dirname, '../../../../public/setbfree');

type Step = (mod: Organ, s: number) => void;
/** Holds a note; `steps` run at the start of their block. */
async function render(params: Array<[number, number]>, { note = 60, steps = {} as Record<number, Step>, blocks = 120 } = {}): Promise<Float32Array> {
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
  const N = 512;
  const l = mod._malloc(N * 4), r = mod._malloc(N * 4);
  for (let w = 0; w < 4; w++) mod._setbfree_process(s, l, r, N);
  mod._setbfree_note_on(s, note, 100);
  const out = new Float32Array(N * blocks);
  for (let b = 0; b < blocks; b++) { steps[b]?.(mod, s); mod._setbfree_process(s, l, r, N); out.set(new Float32Array(memory!.buffer, l, N), b * N); }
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

const MANUAL = 55;
const MANUALS = [['upper', 0], ['lower', 1], ['pedal', 2]] as const;
/** The last quarter of the render: after the release and the reverb tail of a key let go in the first quarter. */
const tail = (x: Float32Array) => rms(x.subarray((x.length * 3) / 4));

describe('organ manual setting', () => {
  // Note 48 is on all three keyboards. Reverb off, so a released key ends in silence.
  const at = (manual: number, ...params: Array<[number, number]>) => render([[38, 0], [MANUAL, manual], ...params], { note: 48 });

  it.each(MANUALS)('notes on %s sound the drawbars of that manual and no others', async (_name, manual) => {
    const plain = await at(manual);
    expect(rms(plain)).toBeGreaterThan(0.001);
    for (const [name, bank] of MANUALS) {
      // The 8 foot drawbar of the bank, in and out
      const moved = change(await at(manual, [bank * 9 + 2, 8]), await at(manual, [bank * 9 + 2, 0]));
      if (bank === manual) expect(moved, `${name} drawbar`).toBeGreaterThan(0.05);
      else expect(moved, `${name} drawbar`).toBeLessThan(1e-3);
    }
  });

  it('the lower vibrato switch works on the lower manual only', async () => {
    const lower = (manual: number, on: number) => at(manual, [31, 5], [32, 0], [33, on]);
    expect(change(await lower(1, 0), await lower(1, 1))).toBeGreaterThan(0.01);
    expect(change(await lower(0, 0), await lower(0, 1))).toBeLessThan(1e-3);
  });

  it('without the setting an organ plays the upper manual, as before', async () => {
    expect(change(await render([[38, 0]], { note: 48 }), await at(0))).toBeLessThan(1e-4);
  });

  it.each([[0, 1], [1, 2], [2, 0]])('a key held on manual %i goes silent when the setting changes to %i before key off', async (from, to) => {
    const base: Array<[number, number]> = [[38, 0], [MANUAL, from]];
    const held = await render(base, { note: 48 });
    const off = await render(base, { note: 48, steps: { 10: (m, s) => m._setbfree_set_param(s, MANUAL, to), 20: (m, s) => m._setbfree_note_off(s, 48) } });
    expect(tail(off)).toBeLessThan(tail(held) / 1000);
  });

  it('a note played again on another manual leaves no key hanging', async () => {
    const again: Step = (m, s) => { m._setbfree_set_param(s, MANUAL, 1); m._setbfree_note_on(s, 48, 100); };
    const base: Array<[number, number]> = [[38, 0], [MANUAL, 0]];
    const off = await render(base, { note: 48, steps: { 10: again, 20: (m, s) => m._setbfree_note_off(s, 48) } });
    const panic = await render(base, { note: 48, steps: { 10: again, 20: (m, s) => m._setbfree_all_notes_off(s) } });
    const held = tail(await render(base, { note: 48 }));
    expect(tail(off)).toBeLessThan(held / 1000);
    expect(tail(panic)).toBeLessThan(held / 1000);
  });

  // The pedal has 32 keys: from C4 up it was silent, and the owner's keyboard starts there.
  it.each(MANUALS)('every note from C-1 to the top sounds on %s', async (_name, manual) => {
    const silent: number[] = [];
    for (let note = 0; note <= 127; note++) {
      if (rms(await render([[38, 0], [MANUAL, manual]], { note, blocks: 24 })) < 0.01) silent.push(note);
    }
    expect(silent).toEqual([]);
  }, 60_000);

  it.each([['pedal', 2, 60, 48], ['pedal', 2, 12, 24], ['upper', 0, 24, 36], ['lower', 1, 108, 96]])(
    '%s (%i): note %i plays the key of note %i', async (_name, manual, note, key) => {
      const base: Array<[number, number]> = [[38, 0], [MANUAL, manual]];
      expect(change(await render(base, { note }), await render(base, { note: key }))).toBeLessThan(1e-3);
    });

  it('a pedal note above the pedalboard goes silent on key off, also after the setting changed', async () => {
    const base: Array<[number, number]> = [[38, 0], [MANUAL, 2]];
    const held = tail(await render(base, { note: 60 }));
    const off = await render(base, { note: 60, steps: { 20: (m, s) => m._setbfree_note_off(s, 60) } });
    const moved = await render(base, { note: 60, steps: { 10: (m, s) => m._setbfree_set_param(s, MANUAL, 0), 20: (m, s) => m._setbfree_note_off(s, 60) } });
    expect(held).toBeGreaterThan(0.01);
    expect(tail(off)).toBeLessThan(held / 1000);
    expect(tail(moved)).toBeLessThan(held / 1000);
  });

  it('two notes on one pedal key: it sounds until both are let go', async () => {
    const base: Array<[number, number]> = [[38, 0], [MANUAL, 2]];
    const both: Record<number, Step> = { 5: (m, s) => m._setbfree_note_on(s, 72, 100), 10: (m, s) => m._setbfree_note_off(s, 60) };
    const one = tail(await render(base, { note: 60, steps: both }));
    expect(one).toBeGreaterThan(0.01);
    expect(tail(await render(base, { note: 60, steps: { ...both, 20: (m, s) => m._setbfree_note_off(s, 72) } }))).toBeLessThan(one / 1000);
  });
});
