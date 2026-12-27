// @vitest-environment node
/**
 * FMP songs ran fast, more so on a 96000 Hz device: each render call threw away the OPNA samples it had not read.
 * A song must not depend on the size of the blocks it is asked for, nor on what was played before it: the chip's reset
 * left square-wave samples of the last song behind, a click of 1.4 % of full scale. Song: Fantasy Zone by Asapi (modland).
 */
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWebBundle, type WebBundle } from '../../test/wasm/webBundle';
import { ROOT, songBuffer } from './workletHarness';

interface Core {
  _malloc(n: number): number;
  _fmplayer_wasm_init(rate: number): number;
  _fmplayer_wasm_load(ptr: number, size: number): number;
  _fmplayer_wasm_render(out: number, frames: number): number;
}

const freshPlayer = () => loadWebBundle<Core>(resolve(ROOT, 'public/fmplayer/Fmplayer.js'), resolve(ROOT, 'public/fmplayer/Fmplayer.wasm'), 'createFmplayer');

/** Loads the song into the player and returns its first five seconds, asked for in blocks of the given size. */
function play({ module: m, heap }: WebBundle<Core>, rate: number, block: number): Float32Array {
  const song = new Uint8Array(songBuffer('src/engine/__tests__/fixtures/fantasy-zone-prome.opi'));
  const src = m._malloc(song.length), out = m._malloc(block * 8), frames = rate * 5;
  expect(m._fmplayer_wasm_init(rate)).toBe(0);
  heap().set(song, src);
  expect(m._fmplayer_wasm_load(src, song.length)).toBe(0);
  const sound = new Float32Array(frames * 2);
  for (let at = 0; at < frames; at += block) {
    const n = Math.min(block, frames - at);
    expect(m._fmplayer_wasm_render(out, n)).toBe(n);
    sound.set(new Float32Array(heap().buffer, out, n * 2), at * 2);
  }
  expect(sound.some((v) => Math.abs(v) > 0.01)).toBe(true);
  return sound;
}
const firstDifference = (a: Float32Array, b: Float32Array) => a.findIndex((v, i) => v !== b[i]);

describe('FMPlayer', () => {
  it.each([44100, 48000, 96000])('plays the same sound in blocks of 128 and 480 frames at %i Hz', async (rate) => {
    expect(firstDifference(play(await freshPlayer(), rate, 128), play(await freshPlayer(), rate, 480))).toBe(-1);
  }, 60_000);

  it.each([44100, 48000, 96000])('plays the same sound when the song is loaded again at %i Hz', async (rate) => {
    const player = await freshPlayer();
    expect(firstDifference(play(player, rate, 128), play(player, rate, 480))).toBe(-1);
  }, 60_000);
});
