/** Renders module bytes with the shipped libopenmpt and loads the shipped soundlib, silently, under vitest. */
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const ROOT = resolve(__dirname, '../../..');
export const SR = 48000;

export function installSoundlib(): void {
  const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
  (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
  const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
  (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
}

interface Mpt {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _openmpt_module_create_from_memory2(...a: number[]): number;
  _openmpt_module_read_float_stereo(h: number, sr: number, n: number, l: number, r: number): number;
  _openmpt_module_destroy(h: number): void;
}

export interface Rendered { left: Float32Array; right: Float32Array; peak: number; rms: number }

/** Null when libopenmpt does not load the bytes. */
export async function renderModule(data: ArrayBuffer | Uint8Array, seconds: number): Promise<Rendered | null> {
  // @ts-expect-error -- untyped Emscripten worklet build
  const factory = (await import('../../../public/chiptune3/libopenmpt.worklet.js')).default as () => Promise<Mpt>;
  const m = await factory();
  const bytes = new Uint8Array(data);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  const h = m._openmpt_module_create_from_memory2(ptr, bytes.length, 0, 0, 0, 0, 0, 0, 0);
  if (!h) return null;
  const L = m._malloc(4 * 4096), R = m._malloc(4 * 4096);
  const total = Math.round(SR * seconds);
  const left = new Float32Array(total), right = new Float32Array(total);
  let n = 0;
  while (n < total) {
    const k = m._openmpt_module_read_float_stereo(h, SR, 4096, L, R);
    if (!k) break;
    left.set(new Float32Array(m.HEAPU8.buffer, L, k).subarray(0, total - n), n);
    right.set(new Float32Array(m.HEAPU8.buffer, R, k).subarray(0, total - n), n);
    n = Math.min(total, n + k);
  }
  m._openmpt_module_destroy(h);
  let peak = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    sum += left[i] ** 2 + right[i] ** 2;
  }
  return { left: left.subarray(0, n), right: right.subarray(0, n), peak, rms: Math.sqrt(sum / (2 * Math.max(1, n))) };
}
