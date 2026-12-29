/**
 * A Symphonie song and a single note keep their speed and pitch whatever rate the audio device runs at. Runs the shipped
 * worklet with its wasm at 44100, 48000 and 96000 Hz; the loudness curve of the song and the rising zero crossings of the
 * note are compared with 48000 Hz.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseSymphonieForPlayback } from '@/lib/import/formats/SymphonieProParser';
import { SYMPHONIE_TEMPLATE_URL, buildSymphoniePreviewSong, symphonieConfigFrom, symphonieTemplateInstrumentFrom } from '../symphonieTemplate';
import type { SymphoniePlaybackData } from '../SymphoniePlaybackData';

interface Proc {
  initModule(rate: number, wasm: ArrayBuffer | null, js: string | null): Promise<void>;
  loadSong(d: SymphoniePlaybackData): void;
  handleMessage(d: { type: string }): Promise<void>;
  process(i: unknown, o: Float32Array[][]): boolean;
}
const dir = resolve(process.cwd(), 'public/symphonie');
const bytes = (file: string): ArrayBuffer => { const f = readFileSync(file); return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer; };

async function play(song: SymphoniePlaybackData, rate: number, seconds: number): Promise<Float32Array> {
  let Ctor: (new () => Proc) | null = null;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Proc) => { Ctor = c; };
  g.sampleRate = rate;
  new Function(readFileSync(resolve(dir, 'SymphonieWasm.worklet.js'), 'utf8'))();
  const mod: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(dir, 'SymphonieWasm.js'), 'utf8'))(
    mod, mod.exports, createRequire(import.meta.url), dir, resolve(dir, 'SymphonieWasm.js'));
  g.createSymphonie = mod.exports;
  const p = new Ctor!();
  await p.initModule(rate, bytes(resolve(dir, 'SymphonieWasm.wasm')), null);
  p.loadSong(song);
  await p.handleMessage({ type: 'play' });
  const out = new Float32Array(Math.floor((seconds * rate) / 128) * 128);
  for (let at = 0; at < out.length; at += 128) p.process([], [[out.subarray(at, at + 128), new Float32Array(128)]]);
  return out;
}

/** Loudness every 20 ms, heard `speed` times as fast. */
const curve = (x: Float32Array, rate: number, speed = 1): number[] => Array.from({ length: Math.floor(x.length / rate / speed / 0.02) - 1 }, (_, k) => {
  const from = Math.floor(k * 0.02 * speed * rate), to = Math.floor((k + 1) * 0.02 * speed * rate);
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / (to - from));
});
function alike(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length), mean = (v: number[]) => v.slice(0, n).reduce((s, x) => s + x, 0) / n, ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}
const turnsPerSecond = (x: Float32Array, rate: number): number => {
  let first = -1, last = 0, count = 0;
  for (let i = Math.floor(0.05 * rate); i < 0.8 * rate; i++) if (x[i - 1] < 0 && x[i] >= 0) { if (first < 0) first = i; else count++; last = i; }
  return (count * rate) / (last - first);
};

describe('Symphonie at any device rate', () => {
  const SECONDS = 20;
  let song: SymphoniePlaybackData, note: SymphoniePlaybackData, plainSong: Float32Array, plainNote: Float32Array;
  beforeAll(async () => {
    song = await parseSymphonieForPlayback(bytes('public/data/songs/symphonie/pas 2 jade.symmod'), 'pas 2 jade');
    const inst = await symphonieTemplateInstrumentFrom(bytes(resolve('public', SYMPHONIE_TEMPLATE_URL.slice(1))));
    note = buildSymphoniePreviewSong({ ...inst, ...symphonieConfigFrom(inst) }, 2, 24);
    plainSong = await play(song, 48000, SECONDS);
    plainNote = await play(note, 48000, 1);
  }, 120_000);

  it('the measure tells a song that runs 8 percent slow', () => {
    expect(alike(curve(plainSong, 48000), curve(plainSong, 48000, 0.92))).toBeLessThan(0.8);
  });

  it.each([44100, 96000])('plays the same at %i Hz', async (rate) => {
    const same = alike(curve(plainSong, 48000), curve(await play(song, rate, SECONDS), rate));
    const cents = 1200 * Math.log2(turnsPerSecond(await play(note, rate, 1), rate) / turnsPerSecond(plainNote, 48000));
    console.log(`Symphonie ${rate} Hz: song curve ${same.toFixed(4)}, note ${cents.toFixed(1)} cents`);
    expect(same).toBeGreaterThan(0.95);
    expect(Math.abs(cents)).toBeLessThan(5);
  }, 120_000);
});
