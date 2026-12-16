import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DEFAULT_LACE, LACE_CONFIG_KEYS } from '../LaceSynth';
import { LACE_PRESETS, laceFromUpstream } from '../lacePresets';

interface LaceModule {
  _lace_create(sr: number): number;
  _lace_process(h: number, l: number, r: number, n: number): void;
  _lace_note_on(h: number, note: number, vel: number): void;
  _lace_note_off(h: number, note: number): void;
  _lace_set_param(h: number, i: number, v: number): void;
  _lace_get_param(h: number, i: number): number;
  _lace_get_num_params(): number;
  _lace_get_active_voices(h: number): number;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/lace');

async function load(): Promise<LaceModule> {
  const factory = new Function(`${readFileSync(resolve(dir, 'Lace.js'), 'utf8')}\nreturn createLace;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<LaceModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Lace.wasm')) });
}

/** RMS over `blocks` 128-frame blocks, both channels */
function render(m: LaceModule, h: number, l: number, r: number, blocks: number): number {
  let sum = 0;
  for (let b = 0; b < blocks; b++) {
    m._lace_process(h, l, r, 128);
    const L = m.HEAPF32.subarray(l >> 2, (l >> 2) + 128), R = m.HEAPF32.subarray(r >> 2, (r >> 2) + 128);
    for (let i = 0; i < 128; i++) sum += L[i] * L[i] + R[i] * R[i];
  }
  return Math.sqrt(sum / (blocks * 256));
}

describe('Lace WASM', () => {
  it('defaults match the engine, presets are in range', async () => {
    const m = await load();
    const h = m._lace_create(48000);
    expect(m._lace_get_num_params()).toBe(LACE_CONFIG_KEYS.length);
    LACE_CONFIG_KEYS.forEach((k, i) => expect(m._lace_get_param(h, i), k).toBeCloseTo(DEFAULT_LACE[k], 5));
    expect(LACE_PRESETS).toHaveLength(14);
    for (const p of LACE_PRESETS) {
      const c = laceFromUpstream(p);
      for (const k of LACE_CONFIG_KEYS) {
        if (k === 'material') expect(c[k]).toBeLessThan(9);
        else if (k === 'exciter') expect(c[k]).toBeLessThan(3);
        else expect(c[k], `${p.name} ${k}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it.each([0, 1, 2])('exciter %i: note-on sounds, note-off releases to silence', async (exciter) => {
    const m = await load();
    const h = m._lace_create(48000);
    const l = m._malloc(512), r = m._malloc(512);
    m._lace_set_param(h, 4, exciter);
    m._lace_set_param(h, 0, 2); // church bell
    expect(render(m, h, l, r, 8)).toBe(0);
    m._lace_note_on(h, 60, 100);
    expect(m._lace_get_active_voices(h)).toBe(1);
    const on = render(m, h, l, r, 40);
    expect(on).toBeGreaterThan(1e-3);
    expect(on).toBeLessThan(1);
    m._lace_note_off(h, 60);
    render(m, h, l, r, 3000); // 8 s: past the release
    expect(m._lace_get_active_voices(h)).toBe(0);
    expect(render(m, h, l, r, 8)).toBe(0);
  });
});
