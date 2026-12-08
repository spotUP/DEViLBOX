/**
 * T0AST keyboard voice (C t0ast_key) on the shipped template public/templates/t0ast.t0ast (BeRo's
 * popcorn): instrument 0, the one a new instrument plays, sounds on a key; an instrument edit
 * (t0ast_set_instrument_param) changes the next key; period 0 releases to silence.
 * Instrument 0 feeds voice 6 through its link (an FM modulator), so the edit is its link amount.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

interface KeyModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _t0ast_open(ptr: number, size: number, rate: number): number;
  _t0ast_render(ptr: number, frames: number): number;
  _t0ast_key(inst: number, period: number): number;
  _t0ast_set_instrument_param(inst: number, field: number, value: number): number;
  _t0ast_get_instrument_param(inst: number, field: number): number;
}

const ROOT = resolve(__dirname, '../../../..');
const RATE = 48000;
const LINK_AMOUNT = 2; // field index of t0ast_set_instrument_param

describe('T0AST keyboard voice', () => {
  it('template instrument 0 sounds on a key and an edit is heard on the next key', async () => {
    const m = (await (await import('../../../../public/t0ast/T0astEdit.js')).default(
      { locateFile: (f: string) => join(ROOT, 'public/t0ast', f) })) as unknown as KeyModule;
    const bytes = readFileSync(join(ROOT, 'public/templates/t0ast.t0ast'));
    const src = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, src);
    expect(m._t0ast_open(src, bytes.length, RATE)).toBe(1);
    const frames = RATE / 2;
    const out = m._malloc(frames * 8);
    const rms = (): number => {
      const got = m._t0ast_render(out, frames);
      const pcm = m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2);
      let s = 0;
      for (const v of pcm) s += v * v;
      return got ? Math.sqrt(s / (got * 2)) : 0;
    };
    const key = (): number => { expect(m._t0ast_key(0, 428)).toBe(1); const r = rms(); m._t0ast_key(0, 0); rms(); rms(); return r; };

    const before = key();
    expect(before).toBeGreaterThan(0.01);
    expect(rms()).toBeLessThan(1e-4); // released
    const amount = m._t0ast_get_instrument_param(0, LINK_AMOUNT);
    expect(amount).toBeGreaterThan(0);
    m._t0ast_set_instrument_param(0, LINK_AMOUNT, 0);
    const after = key();
    expect(after).toBeLessThan(before * 0.5);
  });
});
