/**
 * hybridBuild.ts - opens an Amiga Hybrid song away from the audio thread.
 *
 * _hy_wasm_load renders the wavetables and the frozen instruments: seconds of work. On the audio thread macOS throttles it,
 * because it overruns the real-time budget, and the audio context stood still for up to two minutes. A worker opens the song
 * in a wasm instance of its own and hands back that instance's memory; the worklet copies it in. The allocator, the C statics
 * and the 68k memory all live there, so the player goes on as if it had opened the song itself.
 */

/** The memory of a player that has just opened a song. */
export interface HybridBuild {
  /** The 64 KB pages that hold anything, one after another, and their numbers. */
  pages: Uint8Array;
  numbers: number[];
  heapBytes: number;
  /** The worklet's own two buffers in that memory. */
  outPtr: number;
  countPtr: number;
  sampleRate: number;
}
export interface HybridBuildRequest { wasmBinary: ArrayBuffer; jsCode: string; song: ArrayBuffer; sampleRate: number }

interface Player {
  HEAPU8: Uint8Array;
  _malloc(bytes: number): number;
  _free(at: number): void;
  _hy_wasm_load(file: number, length: number, rate: number): number;
}

const PAGE = 65536;

/** The worker's body. Null when the player refuses the song: the worklet then says why. */
export async function buildHybridSong({ wasmBinary, jsCode, song, sampleRate }: HybridBuildRequest): Promise<HybridBuild | null> {
  const factory = new Function(`${jsCode}\nreturn createAmigaHybrid;`)() as (options: object) => Promise<Player>;
  const m = await factory({ wasmBinary });
  // The sizes of AmigaHybrid.worklet.js initModule: 128 stereo floats, 59 counts.
  const outPtr = m._malloc(1024), countPtr = m._malloc(59 * 4), file = m._malloc(song.byteLength);
  if (!outPtr || !countPtr || !file) return null;
  m.HEAPU8.set(new Uint8Array(song), file);
  if (m._hy_wasm_load(file, song.byteLength, sampleRate) !== 0) return null;
  m._free(file);
  const heap = m.HEAPU8, numbers: number[] = [];
  const words = new Uint32Array(heap.buffer);
  for (let n = 0; n < heap.length / PAGE; n++) {
    if (words.subarray(n * PAGE / 4, (n + 1) * PAGE / 4).some((word) => word !== 0)) numbers.push(n);
  }
  const pages = new Uint8Array(numbers.length * PAGE);
  numbers.forEach((n, i) => pages.set(heap.subarray(n * PAGE, (n + 1) * PAGE), i * PAGE));
  return { pages, numbers, heapBytes: heap.length, outPtr, countPtr, sampleRate };
}

export interface HybridWorker {
  postMessage(request: HybridBuildRequest): void;
  terminate(): void;
  onmessage: ((e: MessageEvent<HybridBuild | null>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
}

/** Replaced in tests. Null where there is no Worker (node). */
export const hybridWorkers: { make: (() => HybridWorker) | null } = {
  make: typeof Worker === 'undefined' ? null
    : () => new Worker(new URL('@/workers/amigaHybridBuild.worker.ts', import.meta.url), { type: 'module' }) as unknown as HybridWorker,
};

interface Kept { request: HybridBuildRequest; build: Promise<HybridBuild | null>; cancel: () => void }
/** The last songs opened, for a second Play and for the keyboard's node; about 4 MB each. */
const kept: Kept[] = [];
const KEEP = 4;

function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
  if (a === b) return true;
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  return x.every((byte, i) => byte === y[i]);
}

/** The opened song, from the last ones or from a worker. Null when there is none: the worklet opens it itself. */
export function openedHybridSong(request: HybridBuildRequest): Promise<HybridBuild | null> {
  const at = kept.findIndex((k) => k.request.sampleRate === request.sampleRate
    && k.request.wasmBinary === request.wasmBinary && sameBytes(k.request.song, request.song));
  if (at >= 0) {
    kept.unshift(...kept.splice(at, 1));
    return kept[0].build;
  }
  if (!hybridWorkers.make) return Promise.resolve(null);
  const worker = hybridWorkers.make();
  let cancel = (): void => {};
  const build = new Promise<HybridBuild | null>((resolve) => {
    const end = (result: HybridBuild | null): void => { worker.terminate(); resolve(result); };
    cancel = () => end(null);
    worker.onmessage = (e) => end(e.data);
    worker.onerror = (e) => { console.error('[AmigaHybrid] the build worker failed:', e.message); end(null); };
    worker.postMessage(request);
  });
  const entry: Kept = { request: { ...request, song: request.song.slice(0) }, build, cancel };
  kept.unshift(entry);
  void build.then((result) => { if (!result && kept.includes(entry)) kept.splice(kept.indexOf(entry), 1); });
  for (const old of kept.splice(KEEP)) old.cancel();
  return build;
}
