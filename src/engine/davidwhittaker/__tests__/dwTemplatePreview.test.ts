/**
 * A standalone David Whittaker instrument (no song) plays from the template module through the real
 * replayer WASM. Sample volume (dw_set_instrument_param 'volume') is only used by modules without
 * envelopes; apb.dw has envelopes, so the replayer ignores it there (davidwhittaker.c ~2013).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { dwPeriodForKey } from '../dwKeyNote';

interface DwModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _dw_create(p: number, n: number, rate: number): number;
  _dw_preview_scan(h: number): void;
  _dw_preview_stop(h: number): void;
  _dw_preview_key(h: number, sample: number, period: number, env: number, arp: number): number;
  _dw_render_multi(h: number, c0: number, c1: number, c2: number, c3: number, frames: number): number;
}

const root = resolve(__dirname, '../../../..');

async function loadWasm(): Promise<DwModule> {
  const dir = resolve(root, 'public/davidwhittaker');
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'DavidWhittaker.js'), 'utf8')}; return createDavidWhittaker;`)(createRequire(import.meta.url), dir) as
    (arg: { wasmBinary: Uint8Array }) => Promise<DwModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'DavidWhittaker.wasm')) });
}

function keyRms(m: DwModule, h: number): number {
  m._dw_preview_key(h, 0, dwPeriodForKey(60), -1, -1);
  const frames = 8192;
  const buf = m._malloc(frames * 4);
  m._dw_render_multi(h, buf, 0, 0, 0, frames);
  const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames);
  let sum = 0;
  for (const s of out) sum += s * s;
  m._free(buf);
  m._dw_preview_stop(h);
  return Math.sqrt(sum / frames);
}

describe('David Whittaker standalone template', () => {
  it('a key plays sample 0 of the template', async () => {
    const m = await loadWasm();
    // same file DavidWhittakerSynth fetches as TEMPLATE_URL
    const bytes = readFileSync(resolve(root, 'public/data/songs/david-whittaker/apb.dw'));
    const p = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, p);
    const h = m._dw_create(p, bytes.length, 48000);
    m._free(p);
    expect(h).not.toBe(0);
    m._dw_preview_scan(h);
    m._dw_preview_stop(h);
    expect(keyRms(m, h)).toBeGreaterThan(0.01);
  });
});
