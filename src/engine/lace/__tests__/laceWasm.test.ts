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
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('reverbSend'), 0); // dry: the send tails outlast the voice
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

  // LACE-FILTER-SENDS: lace.py's sends, the filter at lib.py's default (lp24 127 / 0) on every preset
  it('presets carry lace.py filter and sends', () => {
    const SENDS: Record<string, [number, number]> = {
      Lace: [0, 30], Rosewood: [0, 20], Kalimba: [0, 25], 'Church Bell': [0, 40], 'Glass Harp': [0, 45],
      'Air Glass': [0, 50], Harp: [0, 30], 'Bowed Wire': [0, 30], 'Steel Plate': [10, 40], 'Wood Block': [0, 0],
      Gong: [0, 45], 'Storm Bell': [0, 50], 'Prayer Bowl': [0, 40], 'Rubbed Bowl': [0, 45],
    };
    for (const p of LACE_PRESETS) {
      expect(p.sends, p.name).toEqual(SENDS[p.name]);
      expect(p.filter, p.name).toEqual([127, 0]);
    }
    const c = laceFromUpstream(LACE_PRESETS[0]);
    LACE_CONFIG_KEYS.forEach(k => expect(c[k], k).toBeCloseTo(DEFAULT_LACE[k], 6));
  });

  /** fraction of the energy above 10 kHz: a 4096-frame DFT of the left channel, 0.1 s after a Steel Plate strike */
  const HF_HZ = 1500;
  async function hfShare(note: number, cutoff: number): Promise<number> {
    const m = await load();
    const h = m._lace_create(48000);
    const l = m._malloc(512), r = m._malloc(512);
    const c = laceFromUpstream(LACE_PRESETS.find(p => p.name === 'Steel Plate')!);
    LACE_CONFIG_KEYS.forEach((k, i) => m._lace_set_param(h, i, c[k]));
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('cutoff'), cutoff);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('delaySend'), 0);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('reverbSend'), 0);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('bright'), 1);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('hardness'), 1);
    m._lace_note_on(h, note, 100);
    const N = 4096, x = new Float64Array(N);
    for (let b = 0; b < N / 128; b++) {
      m._lace_process(h, l, r, 128);
      x.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + 128), b * 128);
    }
    for (let n = 0; n < N; n++) x[n] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N); // Hann: no leakage into the top
    let hi = 0, all = 0;
    for (let k = 1; k < N / 2; k++) {
      let re = 0, im = 0;
      for (let n = 0; n < N; n++) { const w = (2 * Math.PI * k * n) / N; re += x[n] * Math.cos(w); im -= x[n] * Math.sin(w); }
      const e = re * re + im * im;
      all += e;
      if (k * 48000 / N > HF_HZ) hi += e;
    }
    return hi / all;
  }

  // The resonator holds almost nothing above 10 kHz (share ~1e-12), so the 10 kHz corner of the open filter at C2 is
  // not measurable there. Equivalent check: cutoff 0.6 puts the keytracked corner at ~0.9 kHz on C2 and ~1.8 kHz on
  // C4, so the share above 1.5 kHz must drop far more on C2 than on C4. Cutoff 1.2 clamps at 20 kHz: unfiltered.
  it('keytrack: the same cutoff closes further on C2 than on C4', async () => {
    const c2 = await hfShare(36, 0.6), c2open = await hfShare(36, 1.2);
    const c4 = await hfShare(60, 0.6), c4open = await hfShare(60, 1.2);
    expect(c2open).toBeGreaterThan(0);
    expect(c2).toBeLessThan(c2open * 0.5);
    expect(c2 / c2open).toBeLessThan((c4 / c4open) * 0.5);
  }, 60000);

  it.each(['delaySend', 'reverbSend'] as const)('%s: the tail outlasts the voice', async (send) => {
    const m = await load();
    const h = m._lace_create(48000);
    const l = m._malloc(512), r = m._malloc(512);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('delaySend'), 0);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('reverbSend'), 0);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf(send), 1);
    m._lace_set_param(h, LACE_CONFIG_KEYS.indexOf('release'), 0); // 1 ms: the voice stops at once
    m._lace_note_on(h, 60, 100);
    render(m, h, l, r, 20);
    m._lace_note_off(h, 60);
    render(m, h, l, r, 4);
    expect(m._lace_get_active_voices(h)).toBe(0);
    expect(render(m, h, l, r, 400)).toBeGreaterThan(1e-4); // ~1 s: past the delay's first echo
  });
});
