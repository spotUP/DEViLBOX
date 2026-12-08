/**
 * A standalone Digital Mugician instrument (no song) plays: the one-instrument module the keyboard
 * copy builds from DEFAULT_DIGMUG through the format's exporter loads in the worklet's replayer WASM,
 * and dm_preview_note on instrument 1 renders sound (it used to read a wave that was not written).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { exportDigitalMugician } from '@/lib/export/DigitalMugicianExporter';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { dmNoteForKey } from '@/engine/digmug/dmKeyNote';
import { DEFAULT_DIGMUG } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';

interface DmModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _dm_create(p: number, n: number, rate: number): number;
  _dm_preview_note(m: number, instrument: number, note: number): number;
  _dm_render(m: number, buf: number, frames: number): number;
}

async function loadWasm(): Promise<DmModule> {
  const dir = resolve(__dirname, '../../../../public/digmug');
  // The worklet build has no ES export; its glue takes the node path and needs require.
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'DigMug.js'), 'utf8')}; return createDigMug;`)(createRequire(import.meta.url), dir) as
    (arg: { wasmBinary: Uint8Array }) => Promise<DmModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'DigMug.wasm')) });
}

async function previewBytes(): Promise<Uint8Array> {
  const inst = { id: 1, name: 'DM', synthType: 'DigMugSynth', digMug: { ...DEFAULT_DIGMUG } } as unknown as InstrumentConfig;
  const out = await exportDigitalMugician(previewSong(inst));
  return new Uint8Array(await (out.data as Blob).arrayBuffer());
}

describe('Digital Mugician one-instrument preview module', () => {
  it('sounds in the replayer WASM with no song loaded', async () => {
    const m = await loadWasm();
    const bytes = await previewBytes();
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    const mod = m._dm_create(p, bytes.length, 48000);
    expect(mod).not.toBe(0);
    expect(m._dm_preview_note(mod, 1, dmNoteForKey(60))).toBeTruthy();
    const frames = 8192;
    const buf = m._malloc(frames * 8);
    m._dm_render(mod, buf, frames);
    const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames * 2);
    let sum = 0;
    for (const s of out) sum += s * s;
    const rms = Math.sqrt(sum / out.length);
    console.log(`[digmug preview] rms=${rms.toFixed(4)}`);
    expect(rms).toBeGreaterThan(0.01);
  });
});
