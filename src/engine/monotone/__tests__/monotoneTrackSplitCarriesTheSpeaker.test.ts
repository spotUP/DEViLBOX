/**
 * ISO-10: a master effect aimed at one MONOTONE track used to play nowhere (the worklet wrote output 0 only).
 * The worklet now splits the PC speaker per sounding track with mt_render_voices and takes an isolated track's
 * share out of the main mix. The invariant: the track buffers together are exactly the speaker (so main minus a
 * track + that track's slot = the unisolated mix), and more than one track is heard.
 *
 * Real Monotone wasm, real song (SWINGIN1.MON, several tracks).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadWebBundle } from '@/test/wasm/webBundle';

interface MonotoneModule {
  _malloc(n: number): number;
  _mt_create(data: number, size: number, sampleRate: number): number;
  _mt_render_voices(m: number, mono: number, voices: number, frames: number): number;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const TRACKS = 12; // MAX_CHANNELS in monotone-wasm/src/monotone.c
const N = 128;

describe('MONOTONE per-track split (ISO-10)', () => {
  it('track buffers sum to the speaker, sample for sample, over several tracks', async () => {
    const dir = join(ROOT, 'public/monotone');
    const b = await loadWebBundle<MonotoneModule>(join(dir, 'Monotone.js'), join(dir, 'Monotone.wasm'), 'createMonotone');
    const mod = b.module;
    const song = new Uint8Array(readFileSync(resolve(ROOT, 'src/lib/import/__tests__/fixtures/monotone/SWINGIN1.MON')));
    const dataPtr = mod._malloc(song.length);
    b.heap().set(song, dataPtr);
    const m = mod._mt_create(dataPtr, song.length, 48000);
    expect(m).not.toBe(0);
    const monoPtr = mod._malloc(N * 4);
    const voicesPtr = mod._malloc(TRACKS * N * 4);

    const heard = new Set<number>();
    let worst = 0;
    for (let block = 0; block < 48000 * 8 / N; block++) {
      expect(mod._mt_render_voices(m, monoPtr, voicesPtr, N)).toBe(N);
      const f32 = new Float32Array(b.heap().buffer);
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let t = 0; t < TRACKS; t++) {
          const v = f32[(voicesPtr >> 2) + t * N + i];
          if (v !== 0) heard.add(t);
          sum += v;
        }
        worst = Math.max(worst, Math.abs(f32[(monoPtr >> 2) + i] - sum));
      }
    }
    expect(worst).toBe(0);
    expect(heard.size).toBeGreaterThan(1);
  });
});
