import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readKWasubWasmData, type KWasubWasmData } from '../kwasubWasm';

const dir = path.resolve(__dirname, '../../../../public/kwasub');
const jsCode = () => fs.readFileSync(path.join(dir, 'KWasub.js'), 'utf8');
const wasmBinary = () => fs.readFileSync(path.join(dir, 'KWasub.wasm'));
let cached: Promise<KWasubWasmData> | null = null;
const load = () => (cached ??= readKWasubWasmData(jsCode(), wasmBinary()));

describe('K-WASUB wasm parameter table', () => {
  it('reads 140 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params).toHaveLength(140);
    for (const p of d.params) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('reads 121 factory presets whose values sit inside the ranges', async () => {
    const d = await load();
    expect(d.presets).toHaveLength(121);
    expect(d.presets[0].name).toBe('JUNGLE / HOOVER DNB');
    for (const preset of d.presets) {
      expect(preset.params).toHaveLength(140);
      preset.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    }
  });

  // Silent at rest; each preset sounds on a held C-2 at 48 kHz (the worklet's resampled path)
  it.each([['HOOVER DNB', 0], ['WOBBLE 01', 1], ['ROLLING REESE', 2], ['DEEP SUB 30', 4], ['INIT SYNTH', 120]])('sounds %s', async (_n, preset) => {
    type M = {
      _kwasub_create(sr: number): number; _kwasub_load_preset(k: number): void; _kwasub_note_on(n: number, v: number): void;
      _kwasub_process(l: number, r: number, n: number): void; _malloc(n: number): number; HEAPF32: Float32Array;
    };
    const factory = new Function(`${jsCode()}\nreturn createKWasub;`)() as (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const m = await factory({ wasmBinary: wasmBinary() });
    expect(m._kwasub_create(48000)).toBe(0);
    m._kwasub_load_preset(preset);
    const N = 24000, l = m._malloc(N * 4), r = m._malloc(N * 4);
    const rms = () => {
      m._kwasub_process(l, r, N);
      const out = new Float32Array(m.HEAPF32.buffer, l, N);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / N);
    };
    expect(rms()).toBeLessThan(1e-4);
    m._kwasub_note_on(36, 100);
    expect(rms() + rms()).toBeGreaterThan(0.01);
  });
});
