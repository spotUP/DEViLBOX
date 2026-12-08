/**
 * A standalone JamCracker instrument (no song) plays: its config written by buildJamBytes loads in
 * the real replayer WASM, and jc_note_on on instrument 0 renders sound through the preview path.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { buildJamBytes } from '@/lib/export/jamExport';
import { deepMerge } from '@/lib/migration';
import { DEFAULT_JAMCRACKER } from '@/types/instrument/defaults';
import type { InstrumentConfig } from '@/types/instrument';

interface JcModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _jc_init(p: number, n: number): number;
  _jc_note_on(instr: number, note: number, vol: number): void;
  _jc_render_preview(p: number, frames: number): number;
}

async function loadWasm(): Promise<JcModule> {
  const dir = resolve(__dirname, '../../../../public/jamcracker');
  // The emscripten glue takes its node path and needs require; the worklet build has no ES export.
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'JamCracker.js'), 'utf8')}; return createJamCracker;`)(createRequire(import.meta.url), dir) as
    (arg: { wasmBinary: Uint8Array }) => Promise<JcModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'JamCracker.wasm')) });
}

function previewBytes(): Uint8Array {
  const inst = { id: 1, name: 'JC', synthType: 'JamCrackerSynth', jamCracker: deepMerge(DEFAULT_JAMCRACKER, {}) } as unknown as InstrumentConfig;
  return buildJamBytes({ instruments: [inst], patterns: [], songPositions: [] }).bytes;
}

describe('JamCracker one-instrument preview module', () => {
  it('keeps the AM wave a typed array through deepMerge', () => {
    const merged = deepMerge(DEFAULT_JAMCRACKER, { waveformData: new Uint8Array(384).fill(7) });
    expect(merged.waveformData).toBeInstanceOf(Uint8Array);
    expect(merged.waveformData?.[0]).toBe(7);
  });

  it('writes one AM instrument with its wave', () => {
    const b = previewBytes();
    expect(String.fromCharCode(...b.subarray(0, 4))).toBe('BeEp');
    expect((b[4] << 8) | b[5]).toBe(1);                // one instrument
    expect(b[6 + 31]).toBe(0x03);                      // AM + loop
    expect(b.subarray(b.length - 384)).toEqual(DEFAULT_JAMCRACKER.waveformData);
  });

  it('sounds in the replayer WASM with no song loaded', async () => {
    const m = await loadWasm();
    const bytes = previewBytes();
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    expect(m._jc_init(p, bytes.length)).toBe(0);
    m._free(p);
    m._jc_note_on(0, 13, 64);
    const frames = 4096;
    const buf = m._malloc(frames * 8);
    m._jc_render_preview(buf, frames);
    const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames * 2);
    let sum = 0;
    for (const s of out) sum += s * s;
    m._free(buf);
    expect(Math.sqrt(sum / out.length)).toBeGreaterThan(0.01);
  });
});
