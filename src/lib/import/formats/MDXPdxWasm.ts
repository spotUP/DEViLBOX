/**
 * MDXPdxWasm.ts - an X68000 PDX sample bank decoded by mdxmini-wasm (MDXmini's own pdxfile.c, OKI ADPCM to 16-bit
 * PCM), so ADPCM instruments hold the tones MDXmini plays. TypeScript only calls the wasm. Loader follows
 * QuartetPsgInstrWasm.ts (public/mdxmini/).
 */
import type { PdxTones } from './MDXParser';

interface MdxminiPdxModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _mdxmini_wasm_pdx_open(buf: number, len: number): number;
  _mdxmini_wasm_pdx_tone(n: number, out: number, max: number): number;
  _mdxmini_wasm_pdx_close(): void;
  HEAPU8: Uint8Array;
  HEAP16: Int16Array;
}

const PDX_TONE_SLOTS = 96 * 16; // MDX_MAX_PDX_TONE_NUMBER * MDX_MAX_PDX_BANK_NUMBER
let loading: Promise<MdxminiPdxModule> | null = null;

function getModule(): Promise<MdxminiPdxModule> {
  loading ??= (async () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const [jsText, wasmBinary] = await Promise.all([
      fetch(`${baseUrl}mdxmini/Mdxmini.js`).then((r) => r.text()),
      fetch(`${baseUrl}mdxmini/Mdxmini.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(jsText + '; return createMdxmini;')() as
      (opts?: Record<string, unknown>) => Promise<MdxminiPdxModule>;
    return factory({ wasmBinary, print: () => {}, printErr: () => {} });
  })().catch((err: unknown) => { loading = null; throw err; });
  return loading;
}

/** Every non-empty tone of the PDX, keyed by bank * 96 + note. Empty map when the wasm cannot read it. */
export async function decodePdxTones(pdx: Uint8Array): Promise<PdxTones> {
  const m = await getModule();
  const tones = new Map<number, Int16Array>();
  const src = m._malloc(pdx.length);
  try {
    m.HEAPU8.set(pdx, src);
    if (m._mdxmini_wasm_pdx_open(src, pdx.length) !== 0) return tones;
    for (let n = 0; n < PDX_TONE_SLOTS; n++) {
      const count = m._mdxmini_wasm_pdx_tone(n, 0, 0);
      if (count <= 0) continue;
      const out = m._malloc(count * 2);
      m._mdxmini_wasm_pdx_tone(n, out, count);
      tones.set(n, m.HEAP16.slice(out >> 1, (out >> 1) + count));
      m._free(out);
    }
    return tones;
  } finally {
    m._mdxmini_wasm_pdx_close();
    m._free(src);
  }
}
