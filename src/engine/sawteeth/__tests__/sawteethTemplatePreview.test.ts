/**
 * A standalone Sawteeth instrument (no Sawteeth song loaded) plays from the shipped template tune
 * (SawteethEngine.createPreviewPlayer falls back to SAWTEETH_TEMPLATE_URL) through the real replayer
 * WASM, and an editor setParam on the template's instrument is heard in the next key.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { SAWTEETH_TEMPLATE_URL } from '../sawteethTemplate';

const root = process.cwd();
const CLIP_MODE = 1; const BOOST = 2; // ST_PARAM ids in SawteethEngine

interface SawteethWasm {
  _malloc(n: number): number; _free(p: number): void;
  _sawteeth_init(ptr: number, len: number): number;
  _sawteeth_get_param(ins: number, id: number): number;
  _sawteeth_set_param(ins: number, id: number, v: number): void;
  _sawteeth_preview_create(ins: number): number;
  _sawteeth_preview_free(h: number): void;
  _sawteeth_preview_note_on(h: number, note: number, vel: number): void;
  _sawteeth_preview_note_off(h: number): void;
  _sawteeth_preview_render(out: number, n: number): number;
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
}

async function load(): Promise<SawteethWasm> {
  const dir = resolve(root, 'public/sawteeth');
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(dir, 'Sawteeth.js'), 'utf8'))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'Sawteeth.js'));
  return (mod.exports as (o: { wasmBinary: Buffer }) => Promise<SawteethWasm>)({ wasmBinary: readFileSync(resolve(dir, 'Sawteeth.wasm')) });
}

function keyRms(m: SawteethWasm, ins: number): number {
  const h = m._sawteeth_preview_create(ins);
  expect(h).toBeGreaterThanOrEqual(0);
  const buf = m._malloc(128 * 8);
  m._sawteeth_preview_note_on(h, 49, 100);
  let sum = 0; let n = 0;
  for (let i = 0; i < 172; i++) {
    m.HEAPF32.fill(0, buf >> 2, (buf >> 2) + 256);
    m._sawteeth_preview_render(buf, 128);
    for (let j = 0; j < 256; j++) { const s = m.HEAPF32[(buf >> 2) + j]; sum += s * s; n++; }
  }
  m._sawteeth_preview_note_off(h); m._sawteeth_preview_free(h); m._free(buf);
  return Math.sqrt(sum / n);
}

describe('Sawteeth standalone template', () => {
  it('a key plays, and a setParam edit (clip + boost) changes it', async () => {
    const m = await load();
    const file = readFileSync(resolve(root, 'public', SAWTEETH_TEMPLATE_URL.slice(1)));
    const p = m._malloc(file.length); m.HEAPU8.set(file, p);
    expect(m._sawteeth_init(p, file.length)).toBe(0);
    m._free(p);
    const before = keyRms(m, 1);
    // Boost only acts through the clip stage: turn hard clip on with a high boost.
    const clip = m._sawteeth_get_param(1, CLIP_MODE);
    m._sawteeth_set_param(1, CLIP_MODE, clip === 0 ? 1 : 0);
    m._sawteeth_set_param(1, BOOST, 8);
    const after = keyRms(m, 1);
    console.log(`[sawteeth] rms clip${clip}=${before.toFixed(4)} edited=${after.toFixed(4)}`);
    expect(before).toBeGreaterThan(0.001);
    expect(Math.abs(before - after)).toBeGreaterThan(before * 0.2);
  });
});
