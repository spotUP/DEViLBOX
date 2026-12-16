import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readLoafBreakerWasmData, type LoafBreakerWasmData } from '../loafbreakerWasm';

const dir = path.resolve(__dirname, '../../../../public/loafbreaker');
const jsCode = () => fs.readFileSync(path.join(dir, 'LoafBreaker.js'), 'utf8');
const wasmBinary = () => fs.readFileSync(path.join(dir, 'LoafBreaker.wasm'));
let cached: Promise<LoafBreakerWasmData> | null = null;
const load = () => (cached ??= readLoafBreakerWasmData(jsCode(), wasmBinary()));

describe('LOAF BREAKER wasm', () => {
  it('reads 6 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params.map(p => p.name)).toEqual(['Break', 'Tempo', 'Pitch', 'Swing', 'Gate', 'Volume']);
    for (const p of d.params) {
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('reads one preset per royalty-free break, values inside the ranges', async () => {
    const d = await load();
    expect(d.presets.map(p => p.name)).toEqual(['AMEN10 135', 'UPDOWN 165', 'AMEN19 172', 'AMEN14 175']);
    d.presets.forEach((preset, b) => {
      expect(preset.params[0]).toBe(b);
      preset.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    });
  });

  // Silent at rest; each preset's break sounds when the loop key (C-3) is held, and a slice key sounds alone
  it.each([0, 1, 2, 3])('sounds preset %i', async (b) => {
    type M = {
      _loafbreaker_create(sr: number): number; _loafbreaker_note_on(n: number): void; _loafbreaker_note_off(n: number): void;
      _loafbreaker_set_param(i: number, v: number): void; _loafbreaker_preset_param(b: number, p: number): number;
      _loafbreaker_num_params(): number; _loafbreaker_process(l: number, r: number, n: number): void;
      _malloc(n: number): number; HEAPF32: Float32Array;
    };
    const factory = new Function(`${jsCode()}\nreturn createLoafBreaker;`)() as (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const m = await factory({ wasmBinary: wasmBinary() });
    expect(m._loafbreaker_create(44100)).toBe(0);
    for (let i = 0; i < m._loafbreaker_num_params(); i++) m._loafbreaker_set_param(i, m._loafbreaker_preset_param(b, i));
    const N = 22050, l = m._malloc(N * 4), r = m._malloc(N * 4);
    const rms = () => {
      m._loafbreaker_process(l, r, N);
      const out = new Float32Array(m.HEAPF32.buffer, l, N);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / N);
    };
    expect(rms()).toBe(0);
    m._loafbreaker_note_on(48);
    expect(rms() + rms()).toBeGreaterThan(0.001);
    m._loafbreaker_note_off(48);
    m._loafbreaker_note_on(60);
    expect(rms()).toBeGreaterThan(0.001);
  });
});
