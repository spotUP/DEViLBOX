/** Renders drum hits with the machine's own engine, off the audio thread and off the page's thread. The logic is plan.ts. */
import { renderHit, type HitJob, type HitModule } from './plan';

export interface HitRequest {
  id: number;
  machine: string;
  /** The engine's files, with the first request for a machine */
  files?: { js: string; wasm: ArrayBuffer };
  rate: number;
  /** The user's ROMs by their index, when this worker does not have these yet */
  roms?: ReadonlyArray<readonly [number, Uint8Array]>;
  job: HitJob;
}
export interface HitAnswer { id: number; samples?: Float32Array<ArrayBuffer>; gains?: number[]; loudness?: number; error?: string }

interface Engine extends HitModule {
  _lemus_create(rate: number, seed: number): number;
  _malloc(bytes: number): number;
  _free(at: number): void;
  _lemus_set_rom(index: number, data: number, size: number): number;
  HEAPU8: Uint8Array;
}
interface Bench { module: Engine; rate: number; left: number; right: number }

const scope = self as unknown as Worker;
const benches = new Map<string, Promise<Bench>>();

async function open(js: string, wasm: ArrayBuffer, rate: number): Promise<Bench> {
  const create = new Function(`${js}\nreturn createLemus;`)() as (options: object) => Promise<Engine>;
  const module = await create({ wasmBinary: wasm });
  if (module._lemus_create(rate, 0) !== 0) throw new Error('lemus_create failed');
  return { module, rate, left: module._malloc(512), right: module._malloc(512) };
}

scope.onmessage = async ({ data }: MessageEvent<HitRequest>) => {
  const { id, machine, files, rate, roms, job } = data;
  try {
    if (files) benches.set(machine, open(files.js, files.wasm, rate));
    const bench = await benches.get(machine)!;
    for (const [index, bytes] of roms ?? []) {
      const at = bench.module._malloc(bytes.length);
      bench.module.HEAPU8.set(bytes, at);
      if (bench.module._lemus_set_rom(index, at, bytes.length) !== 0) throw new Error(`the machine does not take ROM ${index}`);
      bench.module._free(at);
    }
    const hit = renderHit(bench.module, job, bench.rate, bench.left, bench.right);
    scope.postMessage({ id, ...hit } satisfies HitAnswer, [hit.samples.buffer]);
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies HitAnswer);
  }
};
