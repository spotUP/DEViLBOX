import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { readDubplateWasmData, type DubplateWasmData } from '../dubplateWasm';

const dir = path.resolve(__dirname, '../../../../public/dubplate');
const jsCode = () => fs.readFileSync(path.join(dir, 'Dubplate.js'), 'utf8');
const wasmBinary = () => fs.readFileSync(path.join(dir, 'Dubplate.wasm'));
let cached: Promise<DubplateWasmData> | null = null;
const load = () => (cached ??= readDubplateWasmData(jsCode(), wasmBinary()));

describe('DUBPLATE wasm parameter table', () => {
  it('reads 176 named parameters with defaults inside their ranges', async () => {
    const d = await load();
    expect(d.params).toHaveLength(176);
    for (const p of d.params) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.min).toBeLessThanOrEqual(p.def);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('reads 11 styles of 10 pieces whose values sit inside the ranges', async () => {
    const d = await load();
    expect(d.pieces).toHaveLength(110);
    for (const piece of d.pieces) {
      expect(piece.name).toMatch(/ \/ /);
      expect(piece.params).toHaveLength(176);
      piece.params.forEach((v, i) => {
        expect(v).toBeGreaterThanOrEqual(d.params[i].min);
        expect(v).toBeLessThanOrEqual(d.params[i].max);
      });
    }
  });

  // Silent at rest; each voice sounds under tracker control (pad, bass, acid, arp, drum kit kick on C-3)
  it.each([['pad', 0, 60], ['bass', 1, 36], ['acid', 2, 48], ['arp', 4, 60], ['kick', 5, 36]])('sounds the %s voice', async (_n, voice, note) => {
    type M = {
      _dubplate_create(sr: number): number; _dubplate_note_on(v: number, n: number): void;
      _dubplate_process(l: number, r: number, n: number): void; _malloc(n: number): number; HEAPF32: Float32Array;
    };
    const factory = new Function(`${jsCode()}\nreturn createDubplate;`)() as (o: { wasmBinary: Uint8Array }) => Promise<M>;
    const m = await factory({ wasmBinary: wasmBinary() });
    expect(m._dubplate_create(44100)).toBe(0);
    const N = 22050, l = m._malloc(N * 4), r = m._malloc(N * 4);
    const rms = () => {
      m._dubplate_process(l, r, N);
      const out = new Float32Array(m.HEAPF32.buffer, l, N);
      return Math.sqrt(out.reduce((s, x) => s + x * x, 0) / N);
    };
    expect(rms()).toBe(0);
    m._dubplate_note_on(voice, note);
    expect(rms() + rms()).toBeGreaterThan(0.001);
  });
});
