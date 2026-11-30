// @vitest-environment node
/**
 * A real drum sample (TR-707 kick, public/data/samples) played as a Neo Geo ADPCM-A voice by the shipped
 * Furnace dispatch WASM (no mocks): 16-bit PCM -> furnace_dispatch_set_sample -> render_samples (yma_encode
 * in C++) -> ADPCM-A instrument -> note on ADPCM-A 1 -> rendered audio. The sound lasts as long as the
 * sample at the chip's fixed ADPCM-A rate (4751 frames / 18.5 kHz = about 257 ms; there is no pitch per voice)
 * and stops after it, so what is heard is the sample, not a tone.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { userSampleFromWavDataUrl } from '../userSampleWav';

const DIR = resolve(__dirname, '../../../../public/furnace-dispatch');
const KICK = resolve(__dirname, '../../../../public/data/samples/tr707/tr707-kick.wav');
const YM2610 = 57;
const ADPCMA_1 = 7; // FM 1-4 (0-3), SSG 1-3 (4-6), ADPCM-A 1-6 (7-12), ADPCM-B (13)
const RATE = 44100;
const BLOCK = 735; // one 60 Hz tick of audio
const ADPCMA_RATE = 8e6 / 432; // YM2610 ADPCM-A plays every voice at this fixed rate (about 18.5 kHz)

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

/** Per-tick RMS of the left output for `ticks` ticks; the kick is keyed on at tick `keyOnTick` (or never). */
async function renderKick(ticks: number, keyOnTick: number | null): Promise<{ rms: number[]; romBytes: number; frames: number }> {
  const { m, heap } = await loadWasm();
  const kick = userSampleFromWavDataUrl(`data:audio/wav;base64,${readFileSync(KICK).toString('base64')}`, 'tr707-kick.wav');
  m._furnace_init(RATE);
  const h = m._furnace_dispatch_create(YM2610, RATE);
  expect(h).toBeGreaterThan(0);
  const n = kick.data.length;
  const buf = new Uint8Array(32 + n * 2);
  const v = new DataView(buf.buffer);
  v.setUint32(0, n, true);
  buf[12] = 16;
  v.setUint32(16, kick.rate, true);
  for (let i = 0; i < n; i++) v.setInt16(32 + i * 2, kick.data[i], true);
  const sp = m._malloc(buf.length);
  new Uint8Array(heap()).set(buf, sp);
  m._furnace_dispatch_set_sample(h, 0, sp, buf.length);
  m._furnace_dispatch_render_samples(h);
  const romBytes = m._furnace_dispatch_sample_mem(h, 0, 0) as number;
  const ip = m._malloc(4);
  new Uint8Array(heap()).set([0, 0, 0, 0], ip); // initSample 0
  m._furnace_dispatch_set_adpcma_instrument(h, 0, ip, 4);
  const outL = m._malloc(BLOCK * 4), outR = m._malloc(BLOCK * 4);
  const rms: number[] = [];
  for (let t = 0; t < ticks; t++) {
    if (t === keyOnTick) {
      m._furnace_dispatch_cmd(h, 4 /* DIV_CMD_INSTRUMENT */, ADPCMA_1, 0, 1);
      m._furnace_dispatch_cmd(h, 0 /* DIV_CMD_NOTE_ON */, ADPCMA_1, 60, 0);
    }
    m._furnace_dispatch_tick(h);
    m._furnace_dispatch_render(h, outL, outR, BLOCK);
    const f = new Float32Array(heap(), outL, BLOCK);
    rms.push(Math.sqrt(f.reduce((a, x) => a + x * x, 0) / BLOCK));
  }
  return { rms, romBytes, frames: n };
}

describe('Neo Geo ADPCM-A drum from a real sample, shipped WASM', () => {
  it('the TR-707 kick plays on ADPCM-A 1 for about the sample length, then stops', async () => {
    const off = await renderKick(30, null);
    const on = await renderKick(30, 5);
    // ADPCM-A: 4 bits per 16-bit frame, ROM rounded up to 256-byte blocks.
    expect(on.romBytes).toBeGreaterThanOrEqual(Math.floor(4808 / 2));
    expect(Math.max(...off.rms)).toBeLessThan(1e-4);
    const before = Math.max(...on.rms.slice(0, 5));
    const durTicks = (on.frames / ADPCMA_RATE) * 60; // about 15.4 ticks for the 4751-frame kick
    const hit = Math.max(...on.rms.slice(5, 13));
    const tail = on.rms[5 + Math.floor(durTicks * 0.75)]; // still sounding 3/4 in: played at 18.5 kHz, not at 44.1 kHz
    const after = Math.max(...on.rms.slice(5 + Math.ceil(durTicks) + 1));
    // Measured values are printed for the result doc.
    console.log('[NG-6] ADPCM-A kick rms per tick', on.rms.map((x) => x.toFixed(4)).join(' '), 'rom bytes', on.romBytes);
    expect(before).toBeLessThan(1e-4);
    expect(hit).toBeGreaterThan(0.01);
    expect(tail).toBeGreaterThan(hit / 100);
    expect(after).toBeLessThan(hit / 20);
  });
});
