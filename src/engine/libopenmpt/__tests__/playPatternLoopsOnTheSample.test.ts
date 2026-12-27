// @vitest-environment node
/**
 * Play Pattern made every pass of an 8-row pattern 256 samples too long (measured live, 2026-12-27: 73216
 * instead of 72960), so a recorded X/Y pad bank slipped 8 ms per repeat. The player ran into the next
 * pattern and the main thread seeked it back when it heard of the wrong row, two blocks later.
 *
 * Invariant: a looped pattern repeats after exactly its own ticks, nothing of the next pattern sounds, and
 * every row is stamped with its first sample. Real worklet + real libopenmpt wasm.
 */
import { describe, it, expect, beforeAll } from 'vitest';

type Pos = { cmd: string; order: number; row: number; audioTime: number };
type Proc = {
  handleMessage_: (m: { data: { cmd: string; val?: unknown } }) => void;
  process: (i: unknown[], o: Float32Array[][], p: unknown) => boolean;
  port: { postMessage: (m: Pos) => void };
};

const SR = 48000;
const TICK = 960; // 125 BPM
const SPEEDS = [12, 7];
const LENGTH = 3 * (12 + 7) * TICK; // 6 rows, 427.5 blocks of 128: every second pass starts inside a block
const g = globalThis as Record<string, unknown>;
let Ctor!: new (o: unknown) => Proc;

beforeAll(async () => {
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
});

/** Three patterns of 6 rows (D00 on row 5), speeds 12 and 7. A short click on row 2, and in pattern 0 and 2 on row 0. */
const song = (): ArrayBuffer => {
  const SAMPLE = 2000;
  const b = new Uint8Array(1084 + 3 * 1024 + SAMPLE);
  b.set([SAMPLE >> 9, (SAMPLE >> 1) & 255, 0, 64, 0, 0, 0, 1], 20 + 22);
  b[950] = 3; b[951] = 127; b.set([0, 1, 2], 952);
  b.set([...'M.K.'].map((c) => c.charCodeAt(0)), 1080);
  for (let p = 0; p < 3; p++) {
    const cell = (row: number, ch: number, bytes: number[]): void => b.set(bytes, 1084 + p * 1024 + row * 16 + ch * 4);
    for (let row = 0; row < 6; row++) cell(row, 1, [0, 0, 0x0f, SPEEDS[row & 1]]);
    cell(5, 2, [0, 0, 0x0d, 0]);
    for (const row of p === 1 ? [2] : [0, 2]) cell(row, 0, [428 >> 8, 428 & 255, 0x10, 0]);
  }
  for (let i = 0; i < SAMPLE; i++) b[1084 + 3 * 1024 + i] = (i >> 4) & 1 ? 100 : 156;
  return b.buffer;
};

const run = (loop: { start: number; end: number } | null, frames: number, slots = false) => {
  const p = new Ctor({});
  const starts: { order: number; row: number; at: number }[] = [];
  const isolated = new Float32Array(frames);
  const main = new Float32Array(frames);
  p.port.postMessage = (m) => {
    const last = starts[starts.length - 1];
    if (m.cmd === 'pos' && (last?.row !== m.row || last.order !== m.order)) starts.push({ order: m.order, row: m.row, at: Math.round(m.audioTime * SR) });
  };
  const send = (cmd: string, val?: unknown): void => p.handleMessage_({ data: { cmd, val } });
  g.currentTime = 0;
  send('play', song());
  if (loop) { send('setPatternLoop', loop); send('setOrderRow', { o: loop.start, r: 0 }); }
  if (slots) send('addIsolation', { slotIndex: 0, channelMask: 1 });
  for (let at = 0; at + 128 <= frames; at += 128) {
    g.currentTime = at / SR;
    const out = Array.from({ length: 5 }, () => [new Float32Array(128), new Float32Array(128)]);
    p.process([], out, {});
    main.set(out[0][0], at);
    isolated.set(out[1][0], at);
  }
  send('stop');
  return { starts, main, isolated };
};

const loudest = (a: Float32Array, from: number, to: number): number => a.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('Play Pattern loops on the sample', () => {
  it('stamps every row with its first sample, also a row that starts inside a block', () => {
    const { starts } = run(null, LENGTH);
    let at = 0;
    expect(starts.slice(0, 6).map((s) => s.at)).toEqual(SPEEDS.concat(SPEEDS, SPEEDS).map((s) => { const t = at; at += s * TICK; return t; }));
  });

  it('repeats a pattern after its own length and never leaves it', () => {
    const { starts } = run({ start: 1, end: 1 }, 5 * LENGTH);
    expect(new Set(starts.map((s) => s.order))).toEqual(new Set([1]));
    expect(starts.filter((s) => s.row === 0).map((s) => s.at)).toEqual([0, 1, 2, 3, 4].map((n) => n * LENGTH));
  });

  it('lets nothing of the next pattern sound, in the mix and in an isolated channel', () => {
    const { main, isolated } = run({ start: 1, end: 1 }, 4 * LENGTH, true);
    for (const pass of [1, 2, 3]) {
      const from = pass * LENGTH;
      expect(loudest(isolated, from, from + 19 * TICK), `pass ${pass}: rows 0 and 1 hold no note`).toBeLessThan(1e-4);
      expect(loudest(main, from, from + 19 * TICK)).toBeLessThan(1e-4);
      expect(loudest(isolated, from + 19 * TICK, from + 21 * TICK), `pass ${pass}: the click of row 2`).toBeGreaterThan(0.01);
    }
  });

  it('loops a range of two patterns without a gap between them', () => {
    const { starts } = run({ start: 0, end: 1 }, 5 * LENGTH);
    expect(starts.filter((s) => s.row === 0).map((s) => [s.order, s.at])).toEqual([0, 1, 2, 3, 4].map((n) => [n & 1, n * LENGTH]));
  });
});
