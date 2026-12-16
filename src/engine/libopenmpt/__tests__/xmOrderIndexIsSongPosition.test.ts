// @vitest-environment node
/**
 * XM-POS-ABOVE-SONGLEN (owner, 2026-12-16): while an XM played, Position read above the song's total.
 * Measured on dope.xm (116 positions): the order libopenmpt reports is the song position itself
 * (0..115, in order, each holding patternOrder[order]), so the readout never leaves the song.
 * The number read as the total was the pattern Length field (64 rows) beside Position; that
 * field (FT2 puts song length there) is now labelled Rows. This guards the engine half: the reported order is a song position.
 *
 * Real worklet + real libopenmpt wasm + a real XM, played to its end.
 */
import { it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseXMFile } from '@/lib/import/formats/XMParser';

type Msg = { data: { cmd: string; val?: unknown } };
type Proc = {
  handleMessage_: (m: Msg) => void;
  process: (i: unknown[], o: Float32Array[][], p: Record<string, unknown>) => boolean;
  port: { postMessage: (m: Record<string, unknown>) => void };
};

const file = resolve(__dirname, '../../../../public/data/songs/xm/flo boarding - level 1.xm');
let Ctor!: new (o: unknown) => Proc;

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ workletPath);
  for (let i = 0; i < 100 && !g.__libopenmptWarmup; i++) await new Promise((r) => setTimeout(r, 100));
}, 60000);

it('the order libopenmpt reports for an XM is a song position holding the pattern it plays, through the loop', async () => {
  const bytes = readFileSync(file);
  const buf = () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const song = await parseXMFile(buf(), 'flo boarding - level 1.xm');
  const length = song.songPositions.length;

  const p = new Ctor({});
  const seq: number[] = [];
  const wrong: string[] = [];
  p.port.postMessage = (m) => {
    if (m.cmd !== 'pos') return;
    const order = m.order as number;
    if (seq[seq.length - 1] !== order) seq.push(order);
    if (song.songPositions[order] !== m.pattern) wrong.push(`order ${order} played pattern ${m.pattern as number}`);
  };
  p.handleMessage_({ data: { cmd: 'load', val: buf() } });
  p.handleMessage_({ data: { cmd: 'unpause' } });
  const g = globalThis as Record<string, unknown>;
  // Until the song ends or wraps to its start (cap: 20 minutes of audio).
  for (let i = 0; i < 450000 && !(seq.length > length && seq[seq.length - 1] < seq[seq.length - 2]); i++) {
    g.currentTime = (i * 128) / 48000;
    p.process([], [[new Float32Array(128), new Float32Array(128)]], {});
  }

  expect(Math.max(...seq), 'a reported order is inside the song').toBeLessThan(length);
  expect(new Set(seq).size, 'most of the order list played (jumps may skip some)').toBeGreaterThan(length / 2);
  expect(wrong.slice(0, 5)).toEqual([]);
}, 600000);
