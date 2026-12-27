/**
 * An Amiga .sc68 calls its player 50 times a second whatever rate the audio device runs at.
 *
 * The sc68 library set its mixing rate back to 44100 at every load, so the samples between two player calls were
 * counted for 44100: an Amiga tune ran 1.09 times too fast at 48000 Hz and 2.18 times at 96000 Hz.
 *
 * The song is made here: its player call switches Paula volume between 0 and 64 on a constant sample, so every call is
 * one level edge in the sound.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { loadWebBundle } from '@/test/wasm/webBundle';

interface Sc68Module {
  _malloc: (n: number) => number;
  _sc68_wasm_set_sample_rate: (rate: number) => void;
  _sc68_wasm_init: (ptr: number, len: number) => number;
  _sc68_wasm_render: (ptr: number, frames: number) => number;
}

const DIR = join(process.cwd(), 'public/sc68');
const word = (...v: number[]): number[] => v.flatMap((x) => [(x >> 8) & 255, x & 255]);
const long = (x: number): number[] => word(x >>> 16, x & 0xffff);

/** 68000 code at $8000: +0 branches to init, +8 is the player call. */
function amigaSong(): Uint8Array {
  const AUD0 = 0xdff0a0;
  const play = (vol: number): number[] => [
    ...word(0x0a79, 64), ...long(vol),                       // eori.w #64,vol
    ...word(0x33f9), ...long(vol), ...long(AUD0 + 8),        // move.w vol,AUD0VOL
    ...word(0x4e75),
  ];
  const init = (sample: number): number[] => [
    ...word(0x23fc), ...long(sample), ...long(AUD0),         // AUD0LC
    ...word(0x33fc, 16), ...long(AUD0 + 4),                  // AUD0LEN, words
    ...word(0x33fc, 428), ...long(AUD0 + 6),                 // AUD0PER
    ...word(0x33fc, 0), ...long(AUD0 + 8),                   // AUD0VOL
    ...word(0x33fc, 0x8201), ...long(0xdff096),              // DMACON: master and channel 0 on
    ...word(0x4e75),
  ];
  const initAt = 8 + play(0).length;
  const vol = 0x8000 + initAt + init(0).length;
  const code = [
    ...word(0x6000, initAt - 2), ...word(0x4e71, 0x4e71),
    ...play(vol), ...init(vol + 2), ...word(0), ...new Array<number>(32).fill(0x7f),
  ];
  const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
  const size = (n: number): number[] => [n & 255, (n >> 8) & 255, 0, 0];
  const chunk = (id: string, data: number[]): number[] => [...text(`SC${id}`), ...size(data.length), ...data];
  const body = [
    ...chunk('MU', []), ...chunk('FR', [0, 0, 1, 0]), ...chunk('TY', [4, 0, 0, 0]),  // 65536 player calls, Amiga
    ...chunk('DA', code), ...chunk('EF', []),
  ];
  return new Uint8Array([...text('SC68 Music-file / (c) (BeN)jamin Gerard / SasHipA-Dev  \0'), ...text('SC68'), ...size(body.length), ...body]);
}

async function playerCallsPerSecond(rate: number): Promise<number> {
  const { module: m, heap } = await loadWebBundle<Sc68Module>(join(DIR, 'Sc68.js'), join(DIR, 'Sc68.wasm'), 'createSc68');
  const song = amigaSong();
  m._sc68_wasm_set_sample_rate(rate);
  const ptr = m._malloc(song.length);
  heap().set(song, ptr);
  expect(m._sc68_wasm_init(ptr, song.length)).toBe(0);
  const FRAMES = 256;
  const SECONDS = 10;
  const out = m._malloc(FRAMES * 8);
  let edges = 0;
  let loud = false;
  for (let done = 0; done < rate * SECONDS; done += FRAMES) {
    m._sc68_wasm_render(out, FRAMES);
    const pcm = new Float32Array(heap().buffer, out, FRAMES * 2);
    for (let i = 0; i < FRAMES * 2; i += 2) {
      const now = Math.abs(pcm[i]) > 0.05;
      if (now !== loud) { edges++; loud = now; }
    }
  }
  return edges / SECONDS;
}

describe('Amiga .sc68', () => {
  it.each([44100, 48000, 96000, 192000])('calls its player 50 times a second at %i Hz', async (rate) => {
    const calls = await playerCallsPerSecond(rate);
    expect(calls).toBeGreaterThan(49.6);
    expect(calls).toBeLessThan(50.4);
  }, 60_000);
});
