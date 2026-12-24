// @vitest-environment node
/**
 * MAMEEngine and the MAMEChips worklet never freed a ROM they replaced: every upload stayed in the 128 MB heap.
 * The chips play from a bank's memory, so the newest ROM of each bank stays; the Roland SA decodes its three into tables.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { MAMEEngine } from '@/engine/MAMEEngine';

vi.mock('@/utils/audio-context', () => ({ getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000 }) }));

const SIZE = 256 * 1024;
const file = (name: string) => readFileSync(resolve(process.cwd(), 'public/mame', name));
type Module = { _malloc(size: number): number; _free(ptr: number): void; wasmMemory: WebAssembly.Memory };
type Loader = { module: Module; setRom(bank: number, data: Uint8Array): void; loadRsa(rom: Uint8Array): void };

async function engineLoader(): Promise<Loader> {
  vi.stubGlobal('fetch', async (url: string) => new Response(file(url.replace(/^.*mame\//, ''))));
  const engine = MAMEEngine.getInstance();
  await engine.init();
  const rsa = engine.createInstance('rsa', 20000000);
  return {
    module: (engine as unknown as { module: Module }).module,
    setRom: (bank, data) => engine.setRom(bank, data),
    loadRsa: (rom) => engine.rsaLoadRoms(rsa, rom, rom, rom),
  };
}

type Proc = { wasmModule: Module; handleMessage(event: { data: unknown }): Promise<void> };
async function workletLoader(): Promise<Loader> {
  let Processor!: new () => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_name: string, cls: new () => Proc) => { Processor = cls; },
    OscilloscopeMixin: { init: () => {}, capture: () => {} },
  };
  new Function(...Object.keys(scope), file('MAMEChips.worklet.js').toString())(...Object.values(scope));
  const proc = new Processor();
  const send = (data: unknown) => proc.handleMessage({ data });
  // The worklet asks for a factory called MAMEChipsEngine; the build exports MAMEChips
  await send({ type: 'init', wasmBinary: file('MAMEChips.wasm'), jsCode: `${file('MAMEChips.js')}; var MAMEChipsEngine = MAMEChips;` });
  await send({ type: 'createInstance', synthType: 2, clock: 20000000 });
  return {
    module: proc.wasmModule,
    setRom: (bank, data) => { void send({ type: 'setRom', bank, romData: data.slice().buffer }); },
    loadRsa: (rom) => { void send({ type: 'loadRSARoms', ic5: rom.slice().buffer, ic6: rom.slice().buffer, ic7: rom.slice().buffer }); },
  };
}

afterAll(() => vi.unstubAllGlobals());

describe.each([['MAMEEngine', engineLoader], ['MAMEChips worklet', workletLoader]])('%s', (name, start) => {
  it('keeps the newest ROM of each bank and nothing else over repeated loads', async () => {
    const { module, setRom, loadRsa } = await start();
    const { _malloc, _free } = module;
    const held = new Set<number>();
    module._malloc = (size) => { const ptr = _malloc(size); if (size === SIZE) held.add(ptr); return ptr; };
    module._free = (ptr) => { held.delete(ptr); _free(ptr); };
    const rom = (value: number) => new Uint8Array(SIZE).fill(value);
    const before = module.wasmMemory.buffer.byteLength;

    for (let i = 0; i < 200; i++) setRom(0, rom(i));
    setRom(1, rom(201));
    setRom(5, rom(202)); // no such bank: the chips never see it
    const afterBanks = held.size;
    const heap = new Uint8Array(module.wasmMemory.buffer);
    const contents = [...held].map((ptr) => heap[ptr + SIZE - 1]).sort((a, b) => a - b);
    for (let i = 0; i < 20; i++) loadRsa(rom(1));

    console.log(`[heap] ${name}: ${before} -> ${module.wasmMemory.buffer.byteLength}, held ${afterBanks} after banks, ${held.size} after Roland SA`);
    expect(contents).toEqual([199, 201]);
    expect(held.size).toBe(2);
    expect(module.wasmMemory.buffer.byteLength).toBe(before);
  });
});
