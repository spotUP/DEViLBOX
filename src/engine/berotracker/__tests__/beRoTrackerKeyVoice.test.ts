/**
 * BeRoTracker keyboard voice (C brt_key on pattern channel 0, the song's own row routine) on the
 * shipped template public/templates/berotracker.brt (BeRo's "Wonderful dream landscapes"):
 * instrument 1, the one a new instrument plays, sounds on a key (slot 1 is unused in the template,
 * so the key plays the lowest present slot); an instrument edit (brt_set_instrument_param
 * 0 = volume) on that slot lowers the next key; a release falls to silence.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';

interface KeyModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _brt_open(ptr: number, size: number, rate: number): number;
  _brt_render(ptr: number, frames: number): number;
  _brt_key(ins: number, note: number, vel: number): number;
  _brt_instrument_count(): number;
  _brt_set_instrument_param(ins: number, param: number, value: number): number;
  _brt_get_instrument_param(ins: number, param: number): number;
}

const ROOT = resolve(__dirname, '../../../..');
const RATE = 48000;
const VOLUME = 0;
const C4 = 49; // cell note (grid numbering)

describe('BeRoTracker keyboard voice', () => {
  it('template instrument 1 sounds on a key, releases to silence, and a volume edit is heard on the next key', async () => {
    const m = (await (await import('../../../../public/berotracker/BeRoTrackerEdit.js')).default(
      { locateFile: (f: string) => join(ROOT, 'public/berotracker', f) })) as unknown as KeyModule;
    const bytes = readFileSync(join(ROOT, 'public/templates/berotracker.brt'));
    const src = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, src);
    expect(m._brt_open(src, bytes.length, RATE)).toBe(1);
    expect(m._brt_instrument_count()).toBeGreaterThan(0);
    const frames = RATE / 2;
    const out = m._malloc(frames * 8);
    const rms = (): number => {
      const got = m._brt_render(out, frames);
      const pcm = m.HEAPF32.subarray(out >> 2, (out >> 2) + got * 2);
      let s = 0;
      for (const v of pcm) s += v * v;
      return got ? Math.sqrt(s / (got * 2)) : 0;
    };
    const key = (): number => {
      expect(m._brt_key(1, C4, 64)).toBe(1);
      const r = rms();
      m._brt_key(0, 0, 0);
      for (let i = 0; i < 8; i++) rms();
      return r;
    };

    const before = key();
    console.log('[brt key] before', before);
    expect(before).toBeGreaterThan(0.005);
    const released = rms();
    console.log('[brt key] released', released);
    expect(released).toBeLessThan(1e-3);
    let slot = 1;
    while (m._brt_get_instrument_param(slot, VOLUME) < 0) slot++;
    expect(m._brt_get_instrument_param(slot, VOLUME)).toBeGreaterThan(32);
    expect(m._brt_set_instrument_param(slot, VOLUME, 16)).toBe(1);
    expect(m._brt_get_instrument_param(slot, VOLUME)).toBe(16);
    const after = key();
    console.log('[brt key] after', after);
    expect(after).toBeLessThan(before * 0.5);
  });
});
