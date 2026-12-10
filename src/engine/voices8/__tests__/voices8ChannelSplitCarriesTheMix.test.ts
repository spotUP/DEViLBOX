/**
 * ISO-10: a master effect aimed at one 8 Voices channel used to play nowhere (the worklet wrote output 0 only).
 * voices8_render_voices now gives each channel its share of its Paula side; the worklet takes an isolated channel's
 * share out of that side. The invariant: left = channels 0,1,6,7 and right = 2,3,4,5, sample for sample, and more
 * than one channel is heard.
 *
 * Real Voices8 wasm (worklet build is the same source), real song (public/data/songs/8 Voices/Demo-SongI).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

interface Voices8Module {
  HEAPU8: Uint8Array;
  HEAPF32: Float32Array;
  _malloc(n: number): number;
  _voices8_open(data: number, size: number, rate: number): number;
  _voices8_render_voices(out: number, voices: number, frames: number): number;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CHANNELS = 8;
const SIDE = [0, 0, 1, 1, 1, 1, 0, 0];
const N = 128;

describe('8 Voices per-channel split (ISO-10)', () => {
  it('channel buffers sum to their Paula side, sample for sample, over several channels', async () => {
    // Built emscripten glue has no .d.ts: import by URL so tsc does not resolve it.
    const glue = (await import(/* @vite-ignore */ pathToFileURL(resolve(ROOT, 'public/voices8/Voices8Edit.js')).href)) as { default: (o: object) => Promise<Voices8Module> };
    const mod = await glue.default({ locateFile: (f: string) => resolve(ROOT, 'public/voices8', f) });
    const song = new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs/8 Voices/Demo-SongI')));
    const dataPtr = mod._malloc(song.length);
    mod.HEAPU8.set(song, dataPtr);
    expect(mod._voices8_open(dataPtr, song.length, 48000)).toBe(1);
    const outPtr = mod._malloc(N * 2 * 4);
    const voicesPtr = mod._malloc(CHANNELS * N * 4);

    const heard = new Set<number>();
    let worst = 0;
    for (let block = 0; block < 48000 * 8 / N; block++) {
      const got = mod._voices8_render_voices(outPtr, voicesPtr, N);
      const f32 = mod.HEAPF32;
      for (let i = 0; i < got; i++) {
        const sum = [0, 0];
        for (let c = 0; c < CHANNELS; c++) {
          const v = f32[(voicesPtr >> 2) + c * N + i];
          if (v !== 0) heard.add(c);
          sum[SIDE[c]] += v;
        }
        worst = Math.max(worst, Math.abs(f32[(outPtr >> 2) + 2 * i] - sum[0]), Math.abs(f32[(outPtr >> 2) + 2 * i + 1] - sum[1]));
      }
    }
    expect(worst).toBeLessThan(1e-6);
    expect(heard.size).toBeGreaterThan(1);
  });
});
