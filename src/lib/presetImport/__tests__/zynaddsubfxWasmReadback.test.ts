import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Knobs showed defaults after a ZynAddSubFX preset import because zasfx_get_param answered only ~20 of the
// bridge indices the worklet PARAM_MAP drives. Every mapped index must read back what zasfx_set_param wrote.

interface ZynModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _zasfx_create(rate: number): number;
  _zasfx_set_param(s: number, index: number, value: number): void;
  _zasfx_get_param(s: number, index: number): number;
  _zasfx_load_preset_xml(s: number, xml: number, len: number): number;
  wasmMemory: WebAssembly.Memory;
}

const dir = resolve(__dirname, '../../../../public/zynaddsubfx');

async function loadModule(): Promise<ZynModule> {
  const jsCode = readFileSync(resolve(dir, 'ZynAddSubFX.js'), 'utf8');
  const wasmBinary = readFileSync(resolve(dir, 'ZynAddSubFX.wasm'));
  const create = new Function(`${jsCode}\nreturn createZynAddSubFX;`)() as (arg: object) => Promise<ZynModule>;
  return create({ wasmBinary });
}

/** [bridge index, transform] pairs, read from the worklet so the test follows the real map. */
function paramMap(): Array<[number, string]> {
  const src = readFileSync(resolve(dir, 'ZynAddSubFX.worklet.js'), 'utf8');
  const block = src.slice(src.indexOf('const PARAM_MAP = ['), src.indexOf('];', src.indexOf('const PARAM_MAP = [')));
  return [...block.matchAll(/^\s*\[(\d+), '(\w+)'\]/gm)].map((m) => [Number(m[1]), m[2]]);
}

/** A raw bridge value away from the init defaults, in the range the transform produces.
 * raw8 also probes the effect TYPE slots (124 runs before 125), so it must name an effect whose preset table
 * holds the probe: 4 = Phaser (12 presets). 5 = Alienwah has only 4 presets (Alienwah.cpp NUM_PRESETS 4,
 * setpreset clamps to 3), which made 125 read back 3. */
const PROBE: Record<string, number> = { bool01: 127, uni: 100, bi: 90, detune: 10000, oct: 2048, wave: 3, index: 2, raw4: 2, raw8: 4, stages: 4 };

describe('ZynAddSubFX WASM parameter readback', () => {
  it('reads back every PARAM_MAP index the setter writes', async () => {
    const mod = await loadModule();
    const s = mod._zasfx_create(48000);
    const map = paramMap();
    expect(map.length).toBe(63);
    const wrong: string[] = [];
    // A part-effect preset is read from the slot's live effect (EffectMgr::getpreset reads efx->Ppreset; an
    // empty slot answers 0), and the map probes some presets before their types, so give every slot an effect first.
    for (const typeIndex of [120, 122, 124]) mod._zasfx_set_param(s, typeIndex, 1);
    for (const [index, type] of map) {
      const raw = PROBE[type] ?? 100;
      mod._zasfx_set_param(s, index, raw);
      const got = mod._zasfx_get_param(s, index);
      // Seconds, Q and similar go through float curves and integer storage, so allow one step of rounding.
      const tolerance = type === 'detune' ? 2 : 1.5;
      // Zyn stores the enable flags as bool: the setter takes any value > 0 and the getter answers 1,
      // which inverseTransform('bool01') reads as on, so a bool only has to keep its truth.
      const ok = type === 'bool01' ? got > 0 === raw > 0 : Math.abs(got - raw) <= tolerance;
      if (!ok) wrong.push(`${index}(${type}): set ${raw} got ${got}`);
    }
    expect(wrong).toEqual([]);
  });

  // ZYN-CHORUS-TWO-SLOTS: the preset knob wrote slot 2 while the type knob wrote slot 1.
  it.each([['chorus', 62, 63, 120], ['distortion', 65, 66, 124]] as const)('the %s Type and Preset knobs act on one effect slot', async (_name, type, preset, slot) => {
    const mod = await loadModule();
    const s = mod._zasfx_create(48000);
    const src = readFileSync(resolve(dir, 'ZynAddSubFX.worklet.js'), 'utf8').replace(/^import .*$/m, '');
    type Proc = { ready: boolean; module: ZynModule; instance: number; handleMessage(d: object): void };
    let Processor: (new () => Proc) | null = null;
    new Function('AudioWorkletProcessor', 'registerProcessor', 'TimedEventQueue', src)(
      class { port = {}; },
      (_name: string, cls: new () => Proc) => { Processor = cls; },
      class {},
    );
    const proc = new Processor!();
    Object.assign(proc, { ready: true, module: mod, instance: s });
    const turn = (index: number, step: number) => proc.handleMessage({ type: 'setParam', index, value: step / 7, fromKnob: true });
    const slots = () => [120, 121, 122, 123, 124, 125].map((i) => mod._zasfx_get_param(s, i));
    const only = (...held: number[]) => [0, 0, 0, 0, 0, 0].map((_, i) => held[i - (slot - 120)] ?? 0);
    turn(type, 3);
    turn(preset, 2);
    expect(slots()).toEqual(only(3, 2));
    // Another type keeps the preset the knob shows, as the same song does when it is loaded again.
    turn(type, 4);
    expect(slots()).toEqual(only(4, 2));
    turn(type, 0);
    expect(slots()).toEqual(only(0, 0));
  });

  it('loads a bank instrument and reports success', async () => {
    const mod = await loadModule();
    const s = mod._zasfx_create(48000);
    const xml = readFileSync(resolve(dir, 'presets/voiced-saw.xml'));
    const p = mod._malloc(xml.length + 1);
    const heap = new Uint8Array(mod.wasmMemory.buffer);
    heap.set(xml, p);
    heap[p + xml.length] = 0;
    expect(mod._zasfx_load_preset_xml(s, p, xml.length)).toBe(0);
    mod._free(p);
  });
});
