/**
 * A standalone Future Player instrument (no song) plays from the shipped template module through the
 * real replayer WASM, and its config is written into the template's detail struct before each key
 * (FuturePlayerSynth standalone path), so an edit is heard.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fpKeyIndexForMidi } from '@/lib/import/formats/fpGrid';
import { fpTemplateInstrument, FP_TEMPLATE_URL } from '../fpTemplate';
import { fpDetailBytes } from '@/lib/futureplayer/detailOffsets';
import { DEFAULT_FUTUREPLAYER } from '@/types/instrument/defaults';

interface FpModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _fp_wasm_init(p: number, n: number): number;
  _fp_wasm_note_on(ptr: number, note: number, vel: number): void;
  _fp_wasm_note_off(): void;
  _fp_wasm_write_byte(addr: number, v: number): number;
  _fp_wasm_render_preview(buf: number, frames: number): void;
}

const root = resolve(__dirname, '../../../..');

async function loadWasm(): Promise<FpModule> {
  const dir = resolve(root, 'public/futureplayer');
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'FuturePlayer.js'), 'utf8')}; return createFuturePlayer;`)(createRequire(import.meta.url), dir) as
    (arg: { wasmBinary: Uint8Array }) => Promise<FpModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'FuturePlayer.wasm')) });
}

function keyRms(m: FpModule, instrPtr: number): number {
  m._fp_wasm_note_on(instrPtr, fpKeyIndexForMidi(60), 100);
  const frames = 8192;
  const buf = m._malloc(frames * 8);
  m._fp_wasm_render_preview(buf, frames);
  const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames * 2);
  let sum = 0;
  for (const s of out) sum += s * s;
  m._free(buf);
  m._fp_wasm_note_off();
  return Math.sqrt(sum / out.length);
}

describe('Future Player standalone template', () => {
  it('a key plays, and a config edit (volume) changes it', async () => {
    const m = await loadWasm();
    const bytes = readFileSync(resolve(root, 'public', FP_TEMPLATE_URL.slice(1)));
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
    const tpl = fpTemplateInstrument(ab);
    expect(tpl).not.toBeNull();
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    expect(m._fp_wasm_init(p, bytes.length)).toBe(0);
    m._free(p);

    const write = (cfg: typeof DEFAULT_FUTUREPLAYER) => { for (const [a, v] of fpDetailBytes(tpl!.detailPtr, cfg)) m._fp_wasm_write_byte(a, v); };
    write(DEFAULT_FUTUREPLAYER);
    const loud = keyRms(m, tpl!.instrPtr);
    write({ ...DEFAULT_FUTUREPLAYER, volume: 8 });
    const quiet = keyRms(m, tpl!.instrPtr);
    console.log(`[fp] rms default=${loud.toFixed(4)} volume8=${quiet.toFixed(4)}`);
    expect(loud).toBeGreaterThan(0.01);
    expect(Math.abs(loud - quiet)).toBeGreaterThan(loud * 0.2);
  });
});
