/** The work of public/dectalk/DECtalk.worker.js with the same wasm, in this thread: stub it as `Worker`. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

interface Dectalk { cwrap(n: string, r: string | null, a: string[]): (v: unknown) => number; _malloc(n: number): number; _free(p: number): void; _synth_init(): void; _synth_get_wav(p: number, n: number): void; _synth_get_wav_size(): number; HEAPU8: Uint8Array }
const DIR = resolve(process.cwd(), 'public/dectalk');
async function load(): Promise<Dectalk> {
  const { default: create } = createRequire(import.meta.url)(resolve(DIR, 'dectalk_mini.js')) as { default(o: object): Promise<Dectalk> };
  const mod = await create({ wasmBinary: readFileSync(resolve(DIR, 'dectalk_mini.wasm')) });
  mod._synth_init();
  return mod;
}

export class DectalkWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  private mod: Promise<Dectalk> | null = null;

  async postMessage({ id, text, voice, rate }: { id: number; text: string; voice: number; rate: number }): Promise<void> {
    const mod = await (this.mod ??= load());
    mod.cwrap('synth_set_voice', 'number', ['number'])(voice);
    mod.cwrap('synth_set_rate', null, ['number'])(rate);
    mod.cwrap('synth_speak', 'number', ['string'])(text);
    const size = mod._synth_get_wav_size(), at = mod._malloc(size);
    mod._synth_get_wav(at, size);
    const wav = mod.HEAPU8.slice(at, at + size);
    mod._free(at);
    this.onmessage?.({ data: { id, wav } });
  }

  terminate(): void { /* the wasm goes with the worker */ }
}

/** One text rendered: its samples at 11025 Hz. */
export async function dectalkSays(text: string, voice = 0, rate = 200): Promise<Float32Array> {
  const worker = new DectalkWorker();
  const wav = await new Promise<Uint8Array>((done) => {
    worker.onmessage = (e) => done((e.data as { wav: Uint8Array }).wav);
    void worker.postMessage({ id: 0, text, voice, rate });
  });
  return Float32Array.from(new Int16Array(wav.slice(44).buffer), (v) => v / 32768);
}
