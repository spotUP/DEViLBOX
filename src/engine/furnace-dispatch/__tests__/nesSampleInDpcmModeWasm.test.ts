// @vitest-environment node
/**
 * An 8-bit PCM sample on the NES sample channel, played by the shipped Furnace dispatch WASM. A NES chip starts
 * in DPCM mode (Furnace's default), where it reads the sample's DPCM form. The WASM did not make that form from
 * PCM data, so every such sample was silent. `dpcmMode=false` plays the PCM data itself, after a chip reset.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const DIR = resolve(__dirname, '../../../../public/furnace-dispatch');
const NES = 8;
const SAMPLE_CHANNEL = 4;
const INS_AMIGA = 4, INS_NES = 34; // Furnace instrument types; a NES one always plays in DPCM mode
const RATE = 44100;
const BLOCK = 735; // one 60 Hz tick of audio

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadWasm(): Promise<{ m: any; heap: () => ArrayBuffer }> {
  const jsCode = readFileSync(resolve(DIR, 'FurnaceDispatch.js'), 'utf8');
  const wasmBinary = readFileSync(resolve(DIR, 'FurnaceDispatch.wasm'));
  const factory = new Function('require', '__dirname', '__filename', `${jsCode}; return createFurnaceDispatch;`)(
    createRequire(import.meta.url), DIR, resolve(DIR, 'FurnaceDispatch.js'));
  let mem: WebAssembly.Memory | null = null;
  const orig = WebAssembly.instantiate;
  (WebAssembly as any).instantiate = async (...a: any[]) => {
    const r = await (orig as any)(...a);
    mem = (r.instance ?? r).exports.memory;
    return r;
  };
  let m: any;
  try { m = await factory({ wasmBinary, print: () => {}, printErr: () => {} }); } finally { (WebAssembly as any).instantiate = orig; }
  return { m, heap: () => mem!.buffer };
}

/** Peak-to-peak output over `ticks` ticks with one key on the sample channel. */
async function playSample(insType: number, flags: string | null, reset: boolean): Promise<number> {
  const { m, heap } = await loadWasm();
  const put = (bytes: Uint8Array): number => {
    const p = m._malloc(bytes.length);
    new Uint8Array(heap()).set(bytes, p);
    return p;
  };
  m._furnace_init(RATE);
  const h = m._furnace_dispatch_create(NES, RATE);
  const n = 4096;
  const sample = new Uint8Array(32 + n);
  const v = new DataView(sample.buffer);
  v.setUint32(0, n, true);
  sample[12] = 8; // 8-bit PCM
  v.setUint32(16, 10550, true);
  for (let i = 0; i < n; i++) v.setInt8(32 + i, Math.round(100 * Math.sin((i * 2 * Math.PI) / 64)));
  m._furnace_dispatch_set_sample(h, 0, put(sample), sample.length);
  m._furnace_dispatch_render_samples(h);
  m._furnace_dispatch_set_amiga_instrument(h, 0, put(new Uint8Array([insType, 0, 0, 0, 0])), 5); // sample 0
  if (flags !== null) m._furnace_dispatch_set_flags(h, put(new TextEncoder().encode(flags)), flags.length);
  if (reset) m._furnace_dispatch_reset(h);
  const outL = m._malloc(BLOCK * 4), outR = m._malloc(BLOCK * 4);
  let lo = Infinity, hi = -Infinity;
  for (let t = 0; t < 20; t++) {
    if (t === 10) {
      m._furnace_dispatch_cmd(h, 4 /* DIV_CMD_INSTRUMENT */, SAMPLE_CHANNEL, 0, 1);
      m._furnace_dispatch_cmd(h, 0 /* DIV_CMD_NOTE_ON */, SAMPLE_CHANNEL, 72, 0);
    }
    m._furnace_dispatch_tick(h);
    m._furnace_dispatch_render(h, outL, outR, BLOCK);
    if (t < 12) continue; // past the start-up level of the chip
    for (const x of new Float32Array(heap(), outL, BLOCK)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  }
  return hi - lo;
}

describe('NES sample channel with a PCM sample, shipped WASM', () => {
  it('sounds in DPCM mode, the state a NES chip starts in', async () => {
    expect(await playSample(INS_NES, null, false)).toBeGreaterThan(0.05);
    expect(await playSample(INS_AMIGA, null, false)).toBeGreaterThan(0.05);
  });

  it('sounds in PCM mode after a reset', async () => {
    expect(await playSample(INS_AMIGA, 'dpcmMode=false\n', true)).toBeGreaterThan(0.05);
  });
});
