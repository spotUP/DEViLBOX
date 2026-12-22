// @vitest-environment node
/**
 * Turning Auto Dub off and on after the song had looped killed the sound, for up to minutes
 * (owner, 2026-12-22). Each dub send that opens builds a slot (a second libopenmpt module) and joins
 * it to main. The catch-up was the difference of the two position_seconds clocks. Main's clock keeps
 * growing over song loops, a seeked slot's does not, so the audio thread rendered whole passes of the
 * song per slot: 246 s of audio in one 2.7 ms block after two loops.
 *
 * Invariant: joining main costs less than one row of discarded audio, however long the song has played,
 * and lands on main's exact frame. Real worklet + real libopenmpt wasm.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Slot = { modulePtr: number };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  modulePtr: number;
  channels: number;
  isolationSlots: (Slot | null)[];
  dubSlots: (Slot | null)[];
};
type Wasm = {
  _malloc: (n: number) => number;
  _openmpt_module_read_float_stereo: (m: number, sr: number, n: number, l: number, r: number) => number;
  _openmpt_module_get_row_frames: (m: number) => number;
  _openmpt_module_get_current_order: (m: number) => number;
  _openmpt_module_get_current_row: (m: number) => number;
};

const SR = 48000;
/** Longest row of the fixture is far below this; one song pass is about 5.9 million frames. */
const ROW_LIMIT = SR / 2;
/** Past the end of the 122.8 s song, inside its second pass, not on a block or row boundary. */
const LOOPED_FRAMES = 143 * SR + 777;

let Ctor!: new (o: unknown) => Proc;
let wasm!: Wasm;

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  wasm = g.__libopenmpt as Wasm;
});

const song = (): ArrayBuffer => {
  const b = readFileSync(join(process.cwd(), 'src/__tests__/fixtures/micro15-goto80.mod'));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const place = (m: number) => ({
  order: wasm._openmpt_module_get_current_order(m),
  row: wasm._openmpt_module_get_current_row(m),
  frames: wasm._openmpt_module_get_row_frames(m),
});

const advance = (m: number, frames: number): void => {
  const l = wasm._malloc(4096 * 4), r = wasm._malloc(4096 * 4);
  for (let left = frames; left > 0;) {
    const n = wasm._openmpt_module_read_float_stereo(m, SR, Math.min(4096, left), l, r);
    if (n <= 0) throw new Error('song ended instead of looping');
    left -= n;
  }
};

const playLooped = (): Proc => {
  const p = new Ctor({});
  p.handleMessage_({ data: { cmd: 'play', val: song() } });
  p.process([], [[new Float32Array(128), new Float32Array(128)]], {});
  advance(p.modulePtr, LOOPED_FRAMES);
  return p;
};

/** Frames rendered on the audio thread while `run` runs. */
const framesRendered = (run: () => void): number => {
  const real = wasm._openmpt_module_read_float_stereo;
  let total = 0;
  wasm._openmpt_module_read_float_stereo = (...a) => { const n = real(...a); total += n; return n; };
  try { run(); } finally { wasm._openmpt_module_read_float_stereo = real; }
  return total;
};

describe('Auto Dub off and on after the song has looped does not kill the sound', () => {
  it('a dub slot and an isolation slot join main with under one row of catch-up, on its exact frame', () => {
    const p = playLooped();
    const main = place(p.modulePtr);
    expect(main.frames, 'main is part way through a row').toBeGreaterThan(0);

    const send = (cmd: string, val: unknown) => () => p.handleMessage_({ data: { cmd, val } });
    expect(framesRendered(send('dubChannelEnable', { channel: 0 }))).toBeLessThan(ROW_LIMIT);
    expect(framesRendered(send('addIsolation', { slotIndex: 0, channelMask: 1 }))).toBeLessThan(ROW_LIMIT);

    for (const slot of [p.dubSlots[0], p.isolationSlots[0]]) {
      expect(slot, 'the slot was built').toBeTruthy();
      expect(place(slot!.modulePtr)).toEqual(main);
    }
    // Still together some rows later, so the slot did not only report the right place.
    advance(p.modulePtr, SR);
    advance(p.dubSlots[0]!.modulePtr, SR);
    expect(place(p.dubSlots[0]!.modulePtr)).toEqual(place(p.modulePtr));
    p.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);

  it('an edit of the playing song keeps its place with under one row of catch-up', () => {
    const p = playLooped();
    const before = place(p.modulePtr);
    expect(framesRendered(() => p.handleMessage_({ data: { cmd: 'hotReload', val: song() } }))).toBeLessThan(ROW_LIMIT);
    expect(place(p.modulePtr)).toEqual(before);
    p.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);

  it('only channels the song has get a dub slot', () => {
    const p = new Ctor({});
    p.handleMessage_({ data: { cmd: 'play', val: song() } });
    for (let channel = 0; channel < 16; channel++) p.handleMessage_({ data: { cmd: 'dubChannelEnable', val: { channel } } });
    expect(p.dubSlots.flatMap((s, i) => (s ? [i] : []))).toEqual([0, 1, 2, 3]);
    p.handleMessage_({ data: { cmd: 'stop' } });
  }, 60000);
});
