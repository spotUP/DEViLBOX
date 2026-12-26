/** The shipped TR-707 engine (public/mame/TR707.{js,wasm}) and the real ROMs, for tests and tools: renders in memory, no sound made. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import JSZip from 'jszip';

const ROOT = process.cwd();
const BUNDLE = join(ROOT, 'public/mame/TR707.js');
const WASM = join(ROOT, 'public/mame/TR707.wasm');
const ZIP = join(ROOT, 'public/roms/tr707/tr707.zip');
const BLOCK = 128;

/** The ROM is not in the repository: tests that need it are skipped without it. */
export const TR707_CHIP_AVAILABLE = existsSync(BUNDLE) && existsSync(ZIP);

interface TR707Instance {
  initialize(sampleRate: number): void;
  loadROM(offset: number, ptr: number, size: number): void;
  noteOn(note: number, velocity: number): void;
  process(ptrL: number, ptrR: number, numSamples: number): void;
}
interface TR707Module {
  TR707Synth: new () => TR707Instance;
  _malloc(size: number): number;
  _free(ptr: number): void;
}

async function loadChip(): Promise<{ Module: TR707Module; memory: WebAssembly.Memory }> {
  // The bundle is an ES module built for web/worker only. The wasm binary is passed in,
  // so its import.meta.url is never used to fetch: strip the module syntax and evaluate it
  // as a script. Capture the memory during instantiation, as public/mame/TR707.worklet.js
  // does for its heap views.
  let memory: WebAssembly.Memory | null = null;
  const patched: typeof WebAssembly = Object.create(WebAssembly);
  patched.instantiate = (async (...args: unknown[]) => {
    const result = await (WebAssembly.instantiate as (...a: unknown[]) => Promise<
      WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance
    >)(...args);
    const inst = 'instance' in result ? result.instance : result;
    for (const v of Object.values(inst.exports)) {
      if (v instanceof WebAssembly.Memory) { memory = v; break; }
    }
    return result;
  }) as typeof WebAssembly.instantiate;
  const sandbox: Record<string, unknown> = {
    globalThis: null, console, process, TextDecoder, TextEncoder, URL, WebAssembly: patched, Buffer, performance,
  };
  sandbox.globalThis = sandbox;
  const source = readFileSync(BUNDLE, 'utf8')
    .replace(/import\.meta\.url/g, '"file:///TR707.js"')
    .replace(/export default createTR707Module;?\s*$/, '');
  runInNewContext(source, sandbox);
  const factory = sandbox.createTR707Module as (opts: { wasmBinary: Buffer }) => Promise<TR707Module>;
  const Module = await factory({ wasmBinary: readFileSync(WASM) });
  if (!memory) throw new Error('could not capture the wasm memory');
  return { Module, memory };
}

/** Voices, crash and ride in one block, as the app loads them. */
export async function readTR707ROM(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(readFileSync(ZIP));
  const rom = new Uint8Array(0x20000);
  for (const [name, offset] of [['tr707_voices.bin', 0], ['tr707_crash.bin', 0x10000], ['tr707_ride.bin', 0x18000]] as const) {
    rom.set(await zip.file(name)!.async('uint8array'), offset);
  }
  return rom;
}

export interface TR707Chip {
  loadROM(offset: number, data: Uint8Array): void;
  /** Play a note and return both channels. */
  render(note: number, velocity: number, seconds: number): [Float32Array, Float32Array];
}

/** A fresh chip without ROM. */
export async function createTR707Chip(rate: number): Promise<TR707Chip> {
  const { Module, memory } = await loadChip();
  const synth = new Module.TR707Synth();
  synth.initialize(rate);
  const ptrL = Module._malloc(BLOCK * 4), ptrR = Module._malloc(BLOCK * 4);
  return {
    loadROM(offset, data) {
      const ptr = Module._malloc(data.length);
      new Uint8Array(memory.buffer).set(data, ptr);
      synth.loadROM(offset, ptr, data.length);
      Module._free(ptr);
    },
    render(note, velocity, seconds) {
      const blocks = Math.ceil(seconds * rate / BLOCK);
      const left = new Float32Array(blocks * BLOCK), right = new Float32Array(blocks * BLOCK);
      synth.noteOn(note, velocity);
      for (let b = 0; b < blocks; b++) {
        synth.process(ptrL, ptrR, BLOCK);
        left.set(new Float32Array(memory.buffer, ptrL, BLOCK), b * BLOCK);
        right.set(new Float32Array(memory.buffer, ptrR, BLOCK), b * BLOCK);
      }
      return [left, right];
    },
  };
}
