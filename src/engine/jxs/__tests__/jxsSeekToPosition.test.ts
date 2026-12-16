/**
 * Play Song from an order position (JayTrax): jxs_seek plays on silently, whole ticks, to the first frame of the row,
 * and what follows is the straight playback advanced by the same frames, sample for sample. Real song, real Jxs.wasm.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { decodeJxsModule, jxsPlayRange } from '@lib/import/formats/jxsGrid';

const root = path.resolve(__dirname, '../../../..');
const SONG = 'popcorn.jxs';
const POSITION = 3;
const COMPARE = 8192;

interface JxsWasm {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _jxs_open(ptr: number, len: number, track: number): number;
  _jxs_seek(target: number): number;
  _jxs_render(out: number, frames: number): number;
  _jxs_bar(): number; _jxs_step(): number;
}

async function loadModule(): Promise<JxsWasm> {
  const js = fs.readFileSync(path.join(root, 'public/jxs/Jxs.js'), 'utf8')
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."');
  const factory = new Function(js + '\nreturn createJxs;')() as (o: object) => Promise<JxsWasm>;
  return factory({ wasmBinary: fs.readFileSync(path.join(root, 'public/jxs/Jxs.wasm')) });
}

const bytes = fs.readFileSync(path.join(root, 'public/data/songs/jaytrax', SONG));

function open(m: JxsWasm): void {
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  expect(m._jxs_open(ptr, bytes.length, 0)).toBe(1);
}

/** `frames` stereo frames, rendered 128 at a time (the worklet's chunk). */
function render(m: JxsWasm, out: number, frames: number): Float32Array {
  const res = new Float32Array(frames * 2);
  for (let done = 0; done < frames;) {
    const n = Math.min(128, frames - done);
    expect(m._jxs_render(out, n)).toBe(n);
    res.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + n * 2), done * 2);
    done += n;
  }
  return res;
}

describe('JayTrax Play Song from an order position', () => {
  it(`${SONG}: seeking to position ${POSITION} lands on its first row and plays the straight render from there (max diff 0)`, async () => {
    const m = await loadModule();
    const out = m._malloc(128 * 2 * 4);
    const { firstBar } = jxsPlayRange(decodeJxsModule(new Uint8Array(bytes))!);
    const target = (firstBar + POSITION) * 64;

    open(m);
    const frames = m._jxs_seek(target);
    expect(m._jxs_bar() * 64 + m._jxs_step()).toBe(target);
    expect(frames).toBeGreaterThan(0);
    const seeked = render(m, out, COMPARE);

    open(m);
    render(m, out, frames);
    const straight = render(m, out, COMPARE);

    let diff = 0, peak = 0;
    for (let i = 0; i < seeked.length; i++) { diff = Math.max(diff, Math.abs(seeked[i]! - straight[i]!)); peak = Math.max(peak, Math.abs(straight[i]!)); }
    expect(peak).toBeGreaterThan(0.01);
    expect(diff).toBe(0);

    // One row earlier is fewer frames: the seek stops at the row asked for, not the next request edge.
    open(m);
    expect(m._jxs_seek(target - 1)).toBeLessThan(frames);
  });
});
