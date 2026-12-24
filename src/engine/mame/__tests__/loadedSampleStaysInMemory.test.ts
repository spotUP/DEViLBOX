// @vitest-environment node
/**
 * FZ, SWP00, ZSG2 and KS0164 play straight from the memory the worklet loads a sample into. The first three freed that
 * memory after `loadSample`, so whatever was allocated next was heard as the sample; `loadROM` never freed the ROM before.
 */
import { describe, expect, it } from 'vitest';
import { startWorklet, stereoOutputs, type WorkletProc } from '@/engine/__tests__/workletHarness';

const LENGTH = 8192;
type Module = { _malloc(size: number): number; _free(ptr: number): void; wasmMemory: WebAssembly.Memory };
const moduleOf = (proc: WorkletProc) => proc.module as Module;

const square = (loud: number) => new Uint8Array(Int16Array.from({ length: LENGTH }, (_, i) => (i & 16 ? loud : -loud)).buffer);
const blocks = () => new Uint8Array(Uint32Array.from({ length: LENGTH / 4 }, (_, i) => (i & 4 ? 0x7f7f7f70 : 0x81818180)).buffer);
function ks0164Rom(): Uint8Array {
  const data = new Uint8Array(0x8100 + LENGTH * 2);
  const start = 0x8100, end = data.length;
  // One descriptor: start, loop, end (24 bits each), flags, base note. The ROM words are big-endian.
  data.set([0, start >> 8, start & 255, 0, start >> 8, start & 255, end >> 16, (end >> 8) & 255, end & 255, 0, 60], 0x8000);
  data.set(square(24000).map((_, i, all) => all[i ^ 1]), start);
  return data;
}

type Case = [chip: string, message: 'loadSample' | 'loadROM', data: () => Uint8Array];
const CASES: Case[] = [
  ['FZ', 'loadSample', () => square(24000)],
  ['SWP00', 'loadSample', () => square(24000)],
  ['ZSG2', 'loadSample', blocks],
  ['SWP00', 'loadROM', () => square(24000)],
  ['ZSG2', 'loadROM', blocks],
  ['KS0164', 'loadROM', ks0164Rom],
];

const start = (chip: string) => startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));

/** The first tenth of a second of a note. */
function playNote(proc: WorkletProc): number[] {
  (proc.synth as { noteOn(note: number, velocity: number): void }).noteOn(60, 127);
  const sound: number[] = [];
  while (sound.length < 4800) {
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.push(...out[0][0]);
  }
  return sound;
}

describe('a sample loaded into a chip that plays from WASM memory', () => {
  it.each(CASES)('of the %s (%s) sounds the same after later allocations', async (chip, type, data) => {
    const render = async (disturb: boolean) => {
      const { proc, send } = await start(chip);
      await send({ type, data: data().buffer });
      if (disturb) {
        const { _malloc, wasmMemory } = moduleOf(proc);
        for (const size of [16, 512, data().length]) {
          const ptr = _malloc(size);
          new Uint8Array(wasmMemory.buffer).fill(0x55, ptr, ptr + size);
        }
      }
      return playNote(proc);
    };
    const plain = await render(false);
    const disturbed = await render(true);
    const differing = plain.filter((v, i) => v !== disturbed[i]).length;
    console.log(`[buffer] ${chip} ${type}: ${differing} of ${plain.length} samples differ, ${Math.min(...plain)} to ${Math.max(...plain)}`);
    expect(Math.max(...plain.map(Math.abs))).toBeGreaterThan(0.001);
    expect(differing).toBe(0);
  });

  it.each(CASES)('of the %s (%s) is held once, until the next one or dispose', async (chip, type, data) => {
    const { proc, send } = await start(chip);
    const module = moduleOf(proc);
    const { _malloc, _free } = module;
    const held = new Set<number>();
    const big = new Uint8Array(256 * 1024);
    big.set(data());
    module._malloc = (size) => { const ptr = _malloc(size); if (size === big.length) held.add(ptr); return ptr; };
    module._free = (ptr) => { held.delete(ptr); _free(ptr); };
    const load = async (times: number) => { for (let i = 0; i < times; i++) await send({ type, data: big.slice().buffer }); };
    await load(4);
    const before = module.wasmMemory.buffer.byteLength;
    await load(200);
    const after = module.wasmMemory.buffer.byteLength;
    const count = held.size;
    await send({ type: 'dispose' });
    console.log(`[heap] ${chip} ${type}: ${before} -> ${after}, held ${count}, after dispose ${held.size}`);
    expect(after).toBe(before);
    expect(count).toBe(1);
    expect(held.size).toBe(0);
  });
});
