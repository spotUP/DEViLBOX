/**
 * AXS keyboard voice (C axs_key on key track 15) on the shipped template public/templates/axs.axs
 * (Luigi Auriemma's 4 patterns test): instrument 0, the one a new instrument plays, sounds on a key;
 * an instrument edit (axs_set_instrument_param, MIDI controller 7 = volume) lowers the next key;
 * a release (note < 0) fades to silence.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

interface KeyModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _axs_open(ptr: number, size: number, rate: number): number;
  _axs_render(ptr: number, frames: number): number;
  _axs_key(inst: number, note: number, vel: number): number;
  _axs_set_instrument_param(inst: number, ctl: number, value: number): number;
  _axs_get_instrument_param(inst: number, ctl: number): number;
}

const ROOT = resolve(__dirname, '../../../..');
const RATE = 48000;
const VOLUME = 7; // controller number

describe('AXS keyboard voice', () => {
  it('template instrument 0 sounds on a key and a volume edit is heard on the next key', async () => {
    const m = (await (await import('../../../../public/axs/AxsEdit.js')).default(
      { locateFile: (f: string) => join(ROOT, 'public/axs', f) })) as unknown as KeyModule;
    const bytes = readFileSync(join(ROOT, 'public/templates/axs.axs'));
    const src = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, src);
    expect(m._axs_open(src, bytes.length, RATE)).toBe(1);
    const frames = RATE / 2;
    const out = m._malloc(frames * 8);
    const rms = (): number => {
      const got = m._axs_render(out, frames);
      const pcm = m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2);
      let s = 0;
      for (const v of pcm) s += v * v;
      return got ? Math.sqrt(s / (got * 2)) : 0;
    };
    const key = (): number => {
      expect(m._axs_key(0, 60, 100)).toBe(1);
      const r = rms();
      m._axs_key(0, -1, 0);
      for (let i = 0; i < 8; i++) rms();
      return r;
    };

    const before = key();
    expect(before).toBeGreaterThan(0.01);
    expect(rms()).toBeLessThan(1e-3); // released
    expect(m._axs_get_instrument_param(0, VOLUME)).toBeGreaterThan(20);
    expect(m._axs_set_instrument_param(0, VOLUME, 20)).toBe(1);
    expect(m._axs_get_instrument_param(0, VOLUME)).toBe(20);
    const after = key();
    expect(after).toBeLessThan(before * 0.5);
  });
});
