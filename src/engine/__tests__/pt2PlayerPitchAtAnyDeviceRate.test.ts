// @vitest-environment node
/**
 * The pt2-clone player ran Paula at half the rate it was read at, so below 96000 Hz a song was an octave high, and it
 * mixed into buffers that were never allocated. Its pitch and volume over time must be the same at every rate.
 */
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWebBundle } from '../../test/wasm/webBundle';
import { ROOT, songBuffer } from './workletHarness';

interface Core {
  _malloc(n: number): number;
  _pt2_init(rate: number): number;
  _pt2_load_module(ptr: number, size: number): number;
  _pt2_play(position: number, row: number): void;
  _pt2_render(left: number, right: number, frames: number): void;
}

/** MOD with one looped 64 byte sine on row 0: C-2 (period 428) plays it at 7093789.2 / (2 * 428 * 64) = 129.5 Hz. */
function sineMod(): Uint8Array {
  const mod = new Uint8Array(1084 + 1024 + 64);
  const word = (at: number, v: number) => { mod[at] = v >> 8; mod[at + 1] = v & 255; };
  word(20 + 22, 32); mod[20 + 25] = 64; word(20 + 28, 32);
  for (let s = 1; s < 31; s++) word(20 + s * 30 + 28, 1);
  mod[950] = 1; mod[951] = 127;
  mod.set(new TextEncoder().encode('M.K.'), 1080);
  word(1084, 428); mod[1086] = 0x10;
  for (let i = 0; i < 64; i++) mod[1084 + 1024 + i] = Math.round(100 * Math.sin((i / 64) * 2 * Math.PI)) & 255;
  return mod;
}

async function play(rate: number, song: Uint8Array, seconds: number): Promise<Float32Array> {
  const { module: m, heap } = await loadWebBundle<Core>(resolve(ROOT, 'public/pt2/PT2Player.js'), resolve(ROOT, 'public/pt2/PT2Player.wasm'), 'createPT2Replayer');
  const src = m._malloc(song.length), left = m._malloc(512), right = m._malloc(512);
  expect(m._pt2_init(rate)).toBe(1);
  heap().set(song, src);
  expect(m._pt2_load_module(src, song.length)).toBe(1);
  m._pt2_play(0, 0);
  const sound = new Float32Array(Math.floor(rate * seconds / 128) * 128);
  for (let at = 0; at < sound.length; at += 128) {
    m._pt2_render(left, right, 128);
    sound.set(new Float32Array(heap().buffer, left, 128), at);
  }
  return sound;
}

describe('PT2 player', () => {
  it.each([44100, 48000, 96000])('plays C-2 of a 64 byte sine at 129.5 Hz on a %i Hz device', async (rate) => {
    const sound = (await play(rate, sineMod(), 1.2)).subarray(Math.round(rate * 0.1), Math.round(rate * 1.1));
    let rising = 0;
    for (let i = 1; i < sound.length; i++) if (sound[i - 1] < 0 && sound[i] >= 0) rising++;
    expect(sound.some((v) => Math.abs(v) > 0.05)).toBe(true);
    expect(rising).toBeGreaterThanOrEqual(128);
    expect(rising).toBeLessThanOrEqual(131);
  }, 60_000);

  it('plays a song at the same level over time at 48000 and 96000 Hz', async () => {
    const song = new Uint8Array(songBuffer('public/data/songs/amigaklang/JosSs-Cream.mod'));
    const levels = async (rate: number) => {
      const sound = await play(rate, song, 8), block = rate / 50;
      return Array.from({ length: 390 }, (_, k) => Math.sqrt(sound.subarray(k * block, (k + 1) * block).reduce((s, v) => s + v * v, 0) / block));
    };
    const a = await levels(48000), b = await levels(96000);
    expect(Math.max(...a)).toBeGreaterThan(0.01);
    const difference = a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.reduce((s, v) => s + v, 0);
    expect(difference).toBeLessThan(0.1);
  }, 60_000);
});
