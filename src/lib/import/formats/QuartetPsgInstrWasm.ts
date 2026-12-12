/**
 * QuartetPsgInstrWasm.ts - Quartet PSG (.sqt) instrument definitions as Furnace AY macros, decoded by
 * quartet-wasm (quartet_psg_instr.c runs the module's own per-frame instrument routine). TypeScript
 * only calls the wasm and names the macros. Loader follows BenDaglishWasmExtractor (public/quartet/).
 */
import type { FurnaceMacro } from '@/types/instrument/furnace';

interface QuartetWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _qpsg_decode_instrument(buf: number, len: number, def: number, out: number): number;
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
}

const MAX_FRAMES = 255;
let loading: Promise<QuartetWasmModule> | null = null;

function getModule(): Promise<QuartetWasmModule> {
  loading ??= (async () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const [jsText, wasmBinary] = await Promise.all([
      fetch(`${baseUrl}quartet/Quartet.js`).then((r) => r.text()),
      fetch(`${baseUrl}quartet/Quartet.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(jsText + '; return createQuartet;')() as
      (opts?: Record<string, unknown>) => Promise<QuartetWasmModule>;
    return factory({ wasmBinary, print: () => {}, printErr: () => {} });
  })().catch((err: unknown) => { loading = null; throw err; });
  return loading;
}

export interface QuartetPsgInstrument {
  /** Furnace AY wave bits: 1 tone, 2 noise, 3 both. */
  wave: number;
  octaveDown: boolean;
  /** YM volume per frame. */
  volume: number[];
  /** Period offset per frame (period units, positive = lower pitch). */
  period: number[];
  /** Frame both sequences loop back to, -1 when the sound ends. */
  loop: number;
}

/** Decode the 14-byte definitions at the given file offsets (null where the module's tables are not found). */
export async function decodeQuartetPsgInstruments(buf: Uint8Array, offsets: number[]): Promise<(QuartetPsgInstrument | null)[]> {
  const m = await getModule();
  const src = m._malloc(buf.length);
  const out = m._malloc(4 * (4 + 2 * MAX_FRAMES));
  try {
    m.HEAPU8.set(buf, src);
    return offsets.map((def) => {
      const n = m._qpsg_decode_instrument(src, buf.length, def, out);
      if (n < 0) return null;
      const r = m.HEAP32.subarray(out >> 2, (out >> 2) + 4 + 2 * n);
      return { wave: r[0], octaveDown: r[1] !== 0, loop: r[3], volume: [...r.subarray(4, 4 + n)], period: [...r.subarray(4 + n, 4 + 2 * n)] };
    });
  } finally {
    m._free(src);
    m._free(out);
  }
}

const macro = (code: number, data: number[], loop = -1): FurnaceMacro => ({ code, type: code, data, loop, release: -1, mode: 0 });

/**
 * Furnace AY macros: volume (0), arpeggio -12 for octave down (1), wave = mixer (3), pitch (4).
 * shortcut: one macro step per Quartet frame and the period offset used as pitch units, exact only at
 * the module's frame rate with non-linear pitch; upgrade if keyboard sweeps/vibrato sound off.
 */
export function quartetPsgMacros(d: QuartetPsgInstrument): FurnaceMacro[] {
  const out = [macro(0, d.volume, d.loop), macro(3, [d.wave])];
  if (d.octaveDown) out.push(macro(1, [-12]));
  if (d.period.some((p) => p !== 0)) out.push(macro(4, d.period.map((p) => -p), d.loop));
  return out;
}
