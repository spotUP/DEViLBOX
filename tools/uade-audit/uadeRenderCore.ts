/**
 * uadeRenderCore.ts — headless UADE WASM render core (single source of truth)
 *
 * Loads DEViLBOX's UADE WASM bundle (public/uade/UADE.js + .wasm) OUTSIDE a browser
 * — no AudioWorklet, no DOM audio — and renders a module file to raw interleaved
 * float32 samples. Both the render-devilbox CLI (WAV output) and the MaxTrax
 * playback regression test consume this, so the node-environment patching and the
 * IPC render loop live in exactly one place.
 *
 * UADE.js targets ENVIRONMENT='web,worker' and throws when it detects Node. We patch
 * the two Node version checks and provide the `self`/`WorkerGlobalScope` globals it
 * probes before executing it via vm.runInThisContext (avoids esbuild template mangling).
 */

import { uadePlayerHint } from '../../src/lib/import/uadePlayerHint';
import { readFileSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';
import { runInThisContext } from 'vm';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = join(HERE, '../..');
const UADE_JS_PATH = join(PROJECT_ROOT, 'public/uade/UADE.js');
const UADE_WASM_PATH = join(PROJECT_ROOT, 'public/uade/UADE.wasm');

const DEFAULT_CHUNK_SIZE = 4096; // frames per render call

export interface UADEModule {
  _uade_wasm_init(sampleRate: number): number;
  _uade_wasm_load(ptr: number, len: number, hintPtr: number): number;
  _uade_wasm_render(ptrL: number, ptrR: number, frames: number): number;
  _uade_wasm_stop(): void;
  _uade_wasm_cleanup(): void;
  _uade_wasm_set_looping(loop: number): void;
  _uade_wasm_set_one_subsong(on: number): void;
  /** New UADE state on the same wasm memory (entry.c uade_wasm_full_reset); 0 = ok. The worklet runs it before a reload. */
  _uade_wasm_full_reset(): number;
  /** Full IPC reset + replay of this subsong (entry.c uade_wasm_set_subsong). */
  _uade_wasm_set_subsong(subsong: number): void;
  _uade_wasm_get_total_frames(): number;
  /** Put one file into the WASM filesystem so a player's DTP_ExtLoad can open it. */
  _uade_wasm_add_extra_file(namePtr: number, dataPtr: number, len: number): number;
  /** Which eagleplayer accepted the module ("Protracker and family", "AHX v2", …). */
  _uade_wasm_get_player_name(bufPtr: number, maxLen: number): void;
  /** The player's own words for the variant ("type: Noisetracker 2.x"). */
  _uade_wasm_get_format_name(bufPtr: number, maxLen: number): void;
  _uade_wasm_get_subsong_min(): number;
  _uade_wasm_get_subsong_max(): number;
  _uade_wasm_get_subsong_count(): number;
  /** 16 uint32 at bufPtr: per channel period, volume, dma, loop pointer. */
  _uade_wasm_get_channel_snapshot(bufPtr: number): void;
  _malloc(size: number): number;
  _free(ptr: number): void;
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  stringToUTF8(str: string, ptr: number, maxBytes: number): void;
  UTF8ToString(ptr: number, maxBytesToRead?: number): string;
}

/**
 * UADE.js is built with -sENVIRONMENT=worker. Emscripten up to 4.x baked the
 * environment flags in as constants (ENVIRONMENT_IS_NODE=false, ...); 7.x
 * detects them at run time and, with ASSERTIONS=1, aborts when Node or a jsdom
 * window is seen, and refuses any Node version. Pin the flags to the build's
 * own values and drop the version checks so the worker build runs headless.
 */
export function patchUadeJsForNode(jsCode: string): string {
  const out = jsCode
    .replace(/var ENVIRONMENT_IS_WEB=[^;\n]*/, 'var ENVIRONMENT_IS_WEB=false')
    .replace(/var ENVIRONMENT_IS_WORKER=[^;\n]*/, 'var ENVIRONMENT_IS_WORKER=true')
    .replace(/var ENVIRONMENT_IS_NODE=[^;\n]*/, 'var ENVIRONMENT_IS_NODE=false')
    .replace(/var ENVIRONMENT_IS_SHELL=[^;\n]*/, 'var ENVIRONMENT_IS_SHELL=false')
    // Both minimum-Node checks, braced (4.x) or not (7.x); messages hold no quote of their own kind.
    .replace(/if\(currentNodeVersion<[A-Z_0-9]+\)(\{throw new Error\(("[^"]*"|`[^`]*`)\)\}|throw new Error\(("[^"]*"|`[^`]*`)\);?)/g, '');
  if (out.includes('currentNodeVersion<')) throw new Error('UADE.js: Node version check not patched');
  return out;
}

/**
 * Load a FRESH UADE WASM module instance. Every call is independent — some
 * eagleplayers call unguarded exit(1) which corrupts Emscripten module state, so a
 * per-file instance guarantees clean IPC state.
 */
export async function loadUADEModule(
  verbose = false,
  onPrint?: (line: string, isErr: boolean) => void,
): Promise<UADEModule> {
  const wasmBuf = readFileSync(UADE_WASM_PATH);
  const wasmBinary = wasmBuf.buffer.slice(
    wasmBuf.byteOffset,
    wasmBuf.byteOffset + wasmBuf.byteLength,
  );

  let jsCode = readFileSync(UADE_JS_PATH, 'utf8');

  jsCode = patchUadeJsForNode(jsCode);

  // Intercept WebAssembly.instantiate to capture the memory export (heap views must
  // be re-derived from it because Emscripten may not wire HEAPF32 under this loader).
  let capturedMemory: WebAssembly.Memory | null = null;
  const origInstantiate = WebAssembly.instantiate;
  (WebAssembly as unknown as Record<string, unknown>).instantiate = async (
    source: Parameters<typeof WebAssembly.instantiate>[0],
    imports: Parameters<typeof WebAssembly.instantiate>[1],
  ) => {
    const result = await origInstantiate(source, imports);
    const instance = ('instance' in result ? result.instance : result) as WebAssembly.Instance;
    if (instance.exports.memory) {
      capturedMemory = instance.exports.memory as WebAssembly.Memory;
    }
    return result;
  };

  // Browser globals UADE.js probes.
  const g = globalThis as Record<string, unknown>;
  if (typeof g['self'] === 'undefined') g['self'] = globalThis;
  if (!(g['self'] as Record<string, unknown>)['location']) {
    (g['self'] as Record<string, unknown>)['location'] = { href: UADE_JS_PATH };
  }
  if (typeof g['WorkerGlobalScope'] === 'undefined') {
    g['WorkerGlobalScope'] = class FakeWorkerGlobalScope {};
  }

  runInThisContext(jsCode);
  const createUADE = (globalThis as Record<string, unknown>)['createUADE'] as (
    opts: Record<string, unknown>,
  ) => Promise<UADEModule>;
  if (typeof createUADE !== 'function') {
    throw new Error('createUADE not found after loading UADE.js');
  }

  let mod: UADEModule;
  try {
    mod = await createUADE({
      wasmBinary,
      locateFile: (path: string) => (path.endsWith('.wasm') ? UADE_WASM_PATH : path),
      // UADE says WHY it refused a module on these two streams ("load: file not
      // found: smp.x"), and that line is the difference between "the format is
      // broken" and "the sample file is missing". onPrint hands it to the caller.
      print: (text: string) => { onPrint?.(text, false); if (verbose) console.log('[UADE]', text); },
      printErr: (text: string) => { onPrint?.(text, true); if (verbose) console.error('[UADE ERR]', text); },
      onAbort: (reason: string) => { onPrint?.(`abort: ${reason}`, true); console.error('[UADE ABORT]', reason); },
    });
  } finally {
    WebAssembly.instantiate = origInstantiate;
  }

  if (capturedMemory) {
    const buf = (capturedMemory as WebAssembly.Memory).buffer;
    if (!mod.HEAPU8 || mod.HEAPU8.buffer !== buf) {
      mod.HEAPU8 = new Uint8Array(buf);
      mod.HEAPF32 = new Float32Array(buf);
    }
    (mod as unknown as Record<string, unknown>)._wasmMemory = capturedMemory;
  }

  return mod;
}

/** Refresh heap views if WASM memory grew. */
export function refreshHeap(mod: UADEModule): void {
  const mem = (mod as unknown as Record<string, unknown>)._wasmMemory as WebAssembly.Memory | undefined;
  if (!mem) return;
  const buf = mem.buffer;
  if (mod.HEAPU8.buffer !== buf) {
    mod.HEAPU8 = new Uint8Array(buf);
    mod.HEAPF32 = new Float32Array(buf);
  }
}

export interface RenderResult {
  /** Interleaved L+R float32 samples. */
  samples: Float32Array;
  sampleRate: number;
  frames: number;
}

/** One file to put beside the module, named the way the player will open it. */
export interface Companion {
  /** Relative name, e.g. `smpl.turrican_bonus` or `instr/perc1.x`. */
  name: string;
  data: Uint8Array;
}

/**
 * Register companion files in the WASM filesystem — the same mechanism the app
 * uses (UADE.worklet.js `_uade_wasm_add_extra_file`). A two-file format whose
 * sidecar is absent dies exactly like a format that is broken, so anything that
 * judges a module must put the companions there first.
 */
export function addCompanions(mod: UADEModule, companions: Companion[]): void {
  for (const { name, data } of companions) {
    const nameLen = name.length * 4 + 1;
    const namePtr = mod._malloc(nameLen);
    const dataPtr = mod._malloc(data.byteLength);
    if (!namePtr || !dataPtr) throw new Error('malloc failed for companion');
    refreshHeap(mod);
    mod.stringToUTF8(name, namePtr, nameLen);
    mod.HEAPU8.set(data, dataPtr);
    const ret = mod._uade_wasm_add_extra_file(namePtr, dataPtr, data.byteLength);
    mod._free(namePtr);
    mod._free(dataPtr);
    if (ret !== 0) throw new Error(`add_extra_file failed for ${name}`);
  }
}

/** What the loaded module reports about itself. Valid only after a successful load. */
export interface UADEMeta {
  /** The eagleplayer that accepted it. */
  player: string;
  /** The player's own name for the variant; often empty. */
  formatName: string;
  /**
   * The subsong range. Its MINIMUM is frequently not 0 — a harness that assumes
   * subsong 0 exists reports a healthy module as empty.
   */
  subsongMin: number;
  subsongMax: number;
  subsongCount: number;
}

/** Read the metadata UADE publishes after a successful load. */
export function readMeta(mod: UADEModule): UADEMeta {
  const buf = mod._malloc(256);
  try {
    mod._uade_wasm_get_player_name(buf, 256);
    const player = mod.UTF8ToString(buf);
    mod._uade_wasm_get_format_name(buf, 256);
    const formatName = mod.UTF8ToString(buf);
    return {
      player,
      formatName,
      subsongMin: mod._uade_wasm_get_subsong_min(),
      subsongMax: mod._uade_wasm_get_subsong_max(),
      subsongCount: mod._uade_wasm_get_subsong_count(),
    };
  } finally {
    mod._free(buf);
  }
}

/**
 * How many of Paula's four channels have DMA on right now.
 *
 * On real hardware AUDxVOL is WRITE-ONLY, so a register read of it is junk and
 * DMA state is the only honest audibility signal (Up Rough measured all four
 * volumes reading 0 on a build that was audibly playing). Here the snapshot
 * comes out of the emulator's own state rather than a bus read, so volume would
 * in fact be readable — but DMA stays the reported figure, because it is what
 * the device-side twin can measure and the two tables must compare.
 */
export function channelsWithDma(mod: UADEModule, snapshotPtr: number): number {
  mod._uade_wasm_get_channel_snapshot(snapshotPtr);
  refreshHeap(mod);
  const snap = new Uint32Array(mod.HEAPU8.buffer, snapshotPtr, 16);
  let on = 0;
  for (let ch = 0; ch < 4; ch++) if (snap[ch * 4 + 2]) on++;
  return on;
}

/**
 * The subsong a module with an EMPTY default subsong really plays: the first in
 * min..max whose render lasts at least `minFrames` (one second). UADE's own
 * default (load with subsong -1) came first and ended inside that second
 * (eco.gray, FredGray: subsong 0 ends at once). The ADF's single-module
 * song-end handler (third-party/amiga-adf/amiga/uade_glue.s, "EMPTY subsong")
 * steps on by the same one-second rule, so the reference and the disk play the
 * same subsong. A full-length render whose peak is exactly 0 counts as failed
 * too. undefined: no subsong lasts that long and sounds.
 */
export function pickSoundingSubsong<T extends { frames: number; samples?: Float32Array }>(
  min: number,
  max: number,
  minFrames: number,
  render: (subsong: number) => T,
): T | undefined {
  for (let s = min; s <= max; s++) {
    const r = render(s);
    if (r.frames >= minFrames && !isSilent(r)) return r;
  }
  return undefined;
}

/** Peak exactly 0 over the whole render (Desire batmanreturns: subsongs 0 and 1 are digital silence). */
const isSilent = (r: { samples?: Float32Array }): boolean => !!r.samples && !r.samples.some((v) => v !== 0);

/**
 * Render `data` (a module file) to interleaved float32 samples. Loads into a
 * caller-supplied module instance (use a fresh one per file). One-subsong mode with
 * looping off, matching uade123 -1.
 */
export async function renderToSamples(
  mod: UADEModule,
  data: Uint8Array,
  filename: string,
  opts: {
    sampleRate: number;
    seconds: number;
    chunkSize?: number;
    /** Called after every rendered chunk — sample chip state here, not after the fact. */
    onChunk?: (mod: UADEModule, framesSoFar: number) => void;
  },
): Promise<RenderResult> {
  const { sampleRate, seconds } = opts;
  const chunkSize = opts.chunkSize ?? DEFAULT_CHUNK_SIZE;

  const hint = uadePlayerHint(filename);
  const load = (): void => {
    const ptr = mod._malloc(data.byteLength);
    if (!ptr) throw new Error('malloc failed for file data');
    refreshHeap(mod);
    mod.HEAPU8.set(data, ptr);

    const hintLen = hint.length * 4 + 1;
    const hintPtr = mod._malloc(hintLen);
    if (!hintPtr) { mod._free(ptr); throw new Error('malloc failed for filename hint'); }
    mod.stringToUTF8(hint, hintPtr, hintLen);

    mod._uade_wasm_stop();
    mod._uade_wasm_set_looping(0);
    mod._uade_wasm_set_one_subsong(1);

    const loadRet = mod._uade_wasm_load(ptr, data.byteLength, hintPtr);
    mod._free(ptr);
    mod._free(hintPtr);
    if (loadRet !== 0) throw new Error(`_uade_wasm_load failed (ret=${loadRet})`);
  };
  load();

  const ptrL = mod._malloc(chunkSize * 4);
  const ptrR = mod._malloc(chunkSize * 4);
  if (!ptrL || !ptrR) {
    if (ptrL) mod._free(ptrL);
    if (ptrR) mod._free(ptrR);
    throw new Error('malloc failed for audio buffers');
  }

  const maxFrames = sampleRate * seconds;

  // _uade_wasm_render(): 1=ok, 0=song-ended, <0=error. L and R identical (mono mix).
  const renderLoop = (): RenderResult => {
    const allSamples: number[] = [];
    let totalFrames = 0;
    while (totalFrames < maxFrames) {
      const chunk = Math.min(chunkSize, maxFrames - totalFrames);
      const ret = mod._uade_wasm_render(ptrL, ptrR, chunk);
      if (ret <= 0) break;
      refreshHeap(mod);
      const heapF32 = new Float32Array(mod.HEAPU8.buffer);
      const indexL = ptrL >> 2;
      const indexR = ptrR >> 2;
      for (let i = 0; i < chunk; i++) {
        allSamples.push(heapF32[indexL + i]);
        allSamples.push(heapF32[indexR + i]);
      }
      totalFrames += chunk;
      opts.onChunk?.(mod, totalFrames);
    }
    return { samples: new Float32Array(allSamples), sampleRate, frames: totalFrames };
  };

  let result = renderLoop();
  const minFrames = Math.min(sampleRate, maxFrames);
  if (result.frames < minFrames || isSilent(result)) {
    const meta = readMeta(mod);
    result = pickSoundingSubsong(meta.subsongMin, meta.subsongMax, minFrames, (s) => {
      // set_subsong is a no-op once the song ended (entry.c: !s_playing), so reload first.
      load();
      mod._uade_wasm_set_subsong(s);
      return renderLoop();
    }) ?? result;
  }

  mod._free(ptrL);
  mod._free(ptrR);

  return result;
}

/**
 * Convenience: load a fresh module, init, render a file to samples, cleanup.
 * The heavy path used by tests — one call, one throwaway module instance.
 */
export async function renderFileToSamples(
  data: Uint8Array,
  filename: string,
  opts: { sampleRate: number; seconds: number; verbose?: boolean; companions?: Companion[] },
): Promise<RenderResult> {
  const mod = await loadUADEModule(opts.verbose);
  const initRet = mod._uade_wasm_init(opts.sampleRate);
  if (initRet !== 0) throw new Error(`_uade_wasm_init failed (ret=${initRet})`);
  try {
    if (opts.companions?.length) addCompanions(mod, opts.companions);
    return await renderToSamples(mod, data, filename, opts);
  } finally {
    try { mod._uade_wasm_cleanup(); } catch { /* ignore */ }
  }
}

/** Read a file from disk and render it. */
export async function renderPathToSamples(
  inputPath: string,
  opts: { sampleRate: number; seconds: number; verbose?: boolean },
): Promise<RenderResult> {
  return renderFileToSamples(readFileSync(inputPath), basename(inputPath), opts);
}
