import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { DEFAULT_TULLE, TULLE_CONFIG_KEYS, TULLE_SAMPLE_NAMES } from '../TulleSynth';
import { TULLE_PRESETS, tulleFromUpstream } from '../tullePresets';

interface TulleModule {
  _tulle_create(sr: number): number;
  _tulle_process(h: number, l: number, r: number, n: number): void;
  _tulle_note_on(h: number, note: number, vel: number): void;
  _tulle_note_off(h: number, note: number): void;
  _tulle_set_param(h: number, i: number, v: number): void;
  _tulle_get_param(h: number, i: number): number;
  _tulle_get_num_params(): number;
  _tulle_get_num_samples(): number;
  _tulle_get_sample_name(i: number): number;
  _tulle_get_sample_length(i: number): number;
  _tulle_get_active_voices(h: number): number;
  _tulle_get_active_grains(): number;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}

const dir = resolve(__dirname, '../../../../public/tulle');

async function load(): Promise<TulleModule> {
  const factory = new Function(`${readFileSync(resolve(dir, 'Tulle.js'), 'utf8')}\nreturn createTulle;`)() as
    (cfg: { wasmBinary: Uint8Array }) => Promise<TulleModule>;
  return factory({ wasmBinary: readFileSync(resolve(dir, 'Tulle.wasm')) });
}

/** Both channels of `blocks` 128-frame blocks */
function render(m: TulleModule, h: number, l: number, r: number, blocks: number): Float32Array {
  const out = new Float32Array(blocks * 256);
  for (let b = 0; b < blocks; b++) {
    m._tulle_process(h, l, r, 128);
    out.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + 128), b * 256);
    out.set(m.HEAPF32.subarray(r >> 2, (r >> 2) + 128), b * 256 + 128);
  }
  return out;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('Tulle WASM', () => {
  it('defaults match the engine, the bank is the upstream factory set, presets are in range', async () => {
    const m = await load();
    const h = m._tulle_create(48000);
    expect(m._tulle_get_num_params()).toBe(TULLE_CONFIG_KEYS.length);
    TULLE_CONFIG_KEYS.forEach((k, i) => expect(m._tulle_get_param(h, i), k).toBeCloseTo(DEFAULT_TULLE[k], 5));
    expect(m._tulle_get_num_samples()).toBe(TULLE_SAMPLE_NAMES.length);
    const names = TULLE_SAMPLE_NAMES.map((_, i) => m.UTF8ToString(m._tulle_get_sample_name(i)));
    expect(names).toEqual(['kick', 'snare', 'hat', 'clap', 'sweep', 'piano', 'upright', 'strings', 'brass', 'flute',
      'orch hit', 'vinyl', 'classic', 'heat', 'choke', 'ecstasy', 'bowl']);
    TULLE_SAMPLE_NAMES.forEach((n, i) => expect(m._tulle_get_sample_length(i), n).toBeGreaterThan(1000));
    expect(TULLE_PRESETS).toHaveLength(9);
    for (const p of TULLE_PRESETS) {
      const c = tulleFromUpstream(p);
      for (const k of TULLE_CONFIG_KEYS) {
        if (k === 'sample') expect(c[k]).toBeLessThan(TULLE_SAMPLE_NAMES.length);
        else expect(c[k], `${p.name} ${k}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('note-on sounds, note-off releases to silence with no voice or grain left', async () => {
    const m = await load();
    const h = m._tulle_create(48000);
    const l = m._malloc(512), r = m._malloc(512);
    expect(rms(render(m, h, l, r, 8))).toBe(0);
    m._tulle_note_on(h, 60, 100);
    expect(m._tulle_get_active_voices(h)).toBe(1);
    const on = rms(render(m, h, l, r, 375)); // 1 s
    expect(on).toBeGreaterThan(1e-3);
    expect(on).toBeLessThan(1);
    expect(m._tulle_get_active_grains()).toBeGreaterThan(0);
    m._tulle_note_off(h, 60);
    render(m, h, l, r, 3000); // 8 s: past the release
    expect(m._tulle_get_active_voices(h)).toBe(0);
    expect(m._tulle_get_active_grains()).toBe(0);
    expect(rms(render(m, h, l, r, 8))).toBe(0);
  });

  it('grains read the bank: every sample sounds, and each sounds different', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const takes: Float32Array[] = [];
    for (let s = 0; s < TULLE_SAMPLE_NAMES.length; s++) {
      const h = m._tulle_create(48000);
      m._tulle_set_param(h, 0, s);
      m._tulle_set_param(h, 3, 0); // scan off, spray off: the grains read one place
      m._tulle_set_param(h, 2, 0);
      m._tulle_note_on(h, 60, 100);
      const take = render(m, h, l, r, 188); // 0.5 s
      expect(rms(take), TULLE_SAMPLE_NAMES[s]).toBeGreaterThan(1e-4);
      takes.push(take);
    }
    for (let a = 0; a < takes.length; a++)
      for (let b = a + 1; b < takes.length; b++) {
        const d = new Float32Array(takes[a].length).map((_, i) => takes[a][i] - takes[b][i]);
        expect(rms(d), `${TULLE_SAMPLE_NAMES[a]} vs ${TULLE_SAMPLE_NAMES[b]}`).toBeGreaterThan(1e-4);
      }
  });

  // TULLE-LEVEL-WRAP-FX: the factory rows differ by up to 35 dB raw; SAMPLE_GAIN in tulle_synth.c lines them up on
  // the bowl (row 16) at the default patch, C4 held, sends off. Same window as the native measurement (0.5..4.5 s).
  it('every sample plays within 3 dB of the bowl at the default patch', async () => {
    const m = await load();
    const l = m._malloc(512), r = m._malloc(512);
    const level = (s: number) => {
      const h = m._tulle_create(48000);
      m._tulle_set_param(h, 0, s);
      m._tulle_set_param(h, TULLE_CONFIG_KEYS.indexOf('delaySend'), 0);
      m._tulle_set_param(h, TULLE_CONFIG_KEYS.indexOf('reverbSend'), 0);
      m._tulle_note_on(h, 60, 100);
      render(m, h, l, r, 188);
      return 20 * Math.log10(rms(render(m, h, l, r, 1500)));
    };
    const bowl = level(16);
    for (let s = 0; s < TULLE_SAMPLE_NAMES.length; s++)
      expect(Math.abs(level(s) - bowl), TULLE_SAMPLE_NAMES[s]).toBeLessThan(3);
  });
});
