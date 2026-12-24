/**
 * Regression: a looped Delta Music 1 sample repeated only the first half of its loop. The original replayer (uade
 * players/DeltaMusic1.3) writes the repeat length straight to AUDxLEN, which counts words; both players took it as
 * bytes. The two marks in the loop below lie 850 of 1200 bytes apart, the second in the half that was never played.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { deltamusic1Transform } from '../DeltaMusic1Engine';

const RATE = 48000, FRAMES = RATE;
const SAMPLE = 5; // the song's one sample instrument, 2164 bytes

/** crusaders1.dm with one note of the sample on channel 1 and nothing else; the loop is given as the file holds it. */
function songWithLoop(start: number, words: number): Uint8Array {
  const data = new Uint8Array(readFileSync('public/data/songs/delta-music/crusaders1.dm'));
  const view = new DataView(data.buffer, data.byteOffset);
  const section = (n: number) => { let at = 104; for (let i = 0; i < n; i++) at += view.getUint32(4 + i * 4); return at; };
  const blocks = section(4), inst = section(5 + SAMPLE);
  data.fill(0, blocks, section(5));
  data.set([SAMPLE, 45, 0, 0], blocks + data[section(0)] * 64);
  view.setUint16(inst + 26, start);
  view.setUint16(inst + 28, words);
  const pcm = inst + 30;
  data.fill(0, pcm, section(6 + SAMPLE));
  data.fill(100, pcm + 650, pcm + 690);
  data.fill(156, pcm + 1500, pcm + 1540); // -100
  return data;
}

interface Dm1Wasm {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _dm1_create(p: number, n: number, rate: number): number;
  _dm1_render_multi(m: number, a: number, b: number, c: number, d: number, frames: number): number;
}

async function own(data: Uint8Array): Promise<Float32Array> {
  const dir = resolve('public/deltamusic1');
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', deltamusic1Transform(readFileSync(`${dir}/DeltaMusic1.js`, 'utf8')))(
    mod, mod.exports, createRequire(import.meta.url), dir, `${dir}/DeltaMusic1.js`);
  const m = await (mod.exports as (cfg: object) => Promise<Dm1Wasm>)({ wasmBinary: readFileSync(`${dir}/DeltaMusic1.wasm`) });
  const file = m._malloc(data.length);
  m.HEAPU8.set(data, file);
  const song = m._dm1_create(file, data.length, RATE);
  const out = m._malloc(FRAMES * 16), ch = (i: number) => out + i * FRAMES * 4;
  m._dm1_render_multi(song, ch(0), ch(1), ch(2), ch(3), FRAMES);
  return m.HEAPF32.slice(out >> 2, (out >> 2) + FRAMES);
}

async function nuade(data: Uint8Array): Promise<Float32Array> {
  const engine = await NuadeHeadless.create(RATE);
  engine.open(data, 'loop.dm', 'deltamusic1');
  engine.start(0);
  const voice = engine.render(FRAMES, true).voices[0];
  engine.close();
  return voice;
}

/** Frames where the first (positive) and the second (negative) mark begin. */
function marks(pcm: Float32Array): { first: number[]; second: number[] } {
  const half = pcm.reduce((top, v) => Math.max(top, Math.abs(v)), 0) / 2;
  const starts = (sign: number) => Array.from(pcm.keys()).filter((i) => i > 0 && sign * pcm[i] > half && sign * pcm[i - 1] <= half);
  return { first: starts(1), second: starts(-1) };
}

describe.each([['the DeltaMusic1 engine', own], ['nuade', nuade]] as const)('Delta Music 1 sample loop in %s', (_name, play) => {
  it('repeats the whole loop: the length counts words', async () => {
    const { first, second } = marks(await play(songWithLoop(600, 600)));
    expect(first.length).toBeGreaterThan(3);
    expect(second.length).toBeGreaterThan(3);
    expect((second[1] - first[1]) / (first[2] - first[1])).toBeCloseTo(850 / 1200, 1);
  });

  it('a loop that runs past the sample stops at its end', async () => {
    const { first, second } = marks(await play(songWithLoop(600, 5000)));
    expect((second[1] - first[1]) / (first[2] - first[1])).toBeCloseTo(850 / 1564, 1);
  });

  it('repeat length 1 plays the sample once', async () => {
    const { first, second } = marks(await play(songWithLoop(0, 1)));
    expect([first.length, second.length]).toEqual([1, 1]);
  });
});
