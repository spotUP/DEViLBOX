/**
 * A Psycle song plays in tune and in time at every context rate, and shows the tempo it plays at.
 *
 * The vendored silent driver always answers 44100 Hz while the wrapper ran the sequencer at 48000: a 48000 Hz context
 * heard the sampler 1.47 semitones high, a 44100 Hz one heard the song 8.8 % slow. The importer wrote 125 BPM at speed 6
 * for every song. The product worklet and wasm play the corpus songs here at both rates.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, startWorklet, stereoOutputs, loadSharedWorkletScripts, songBuffer } from './workletHarness';
import { cpsycleKeyCopy } from '@/engine/cpsycle/cpsycleEditWasm';
import * as parser from '@/lib/import/formats/CpsycleParser';

const BLOCK = 128;
const SONGS = [
  { file: '8bit05.psy', bpm: 46, lines: 16, shown: { speed: 6, bpm: 184 } },
  { file: 'acidate.psy', bpm: 125, lines: 8, shown: { speed: 3, bpm: 125 } },
];
const song = (file: string) => songBuffer(`public/data/songs/psycle/${file}`);

/** `seconds` of the left channel at `rate`, and the frame each row was posted at. */
async function play(data: ArrayBuffer, rate: number, seconds: number) {
  loadSharedWorkletScripts();
  const { proc, send, posted } = await startWorklet('cpsycle', 'Cpsycle');
  // CpsycleEngine posts the context's rate with the init
  const wasm = (ext: string) => readFileSync(resolve(ROOT, `public/cpsycle/Cpsycle.${ext}`));
  await send({ type: 'init', sampleRate: rate, wasmBinary: wasm('wasm'), jsCode: wasm('js').toString('utf8') });
  await send({ type: 'loadModule', moduleData: data });
  const left = new Float32Array(Math.ceil(seconds * rate / BLOCK) * BLOCK);
  const rows: number[] = [];
  let seen = posted.length;
  for (let at = 0; at < left.length; at += BLOCK) {
    const out = stereoOutputs(2);
    proc.process([], out);
    left.set(out[0][0], at);
    for (; seen < posted.length; seen++) if (posted[seen].type === 'position') rows.push(at);
  }
  return { left, rows };
}

/** The period of a steady tone in frames: the first peak of its autocorrelation, between samples. */
function period(x: Float32Array): number {
  const n = 8192, r: number[] = [];
  for (let lag = 20; lag < 1200; lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) { ab += x[i] * x[i + lag]; aa += x[i] ** 2; bb += x[i + lag] ** 2; }
    r[lag] = ab / Math.sqrt(aa * bb);
  }
  const top = Math.max(...r.slice(20));
  expect(top, 'a steady tone').toBeGreaterThan(0.9);
  const at = r.findIndex((v, i) => i > 20 && v > 0.95 * top && v >= r[i - 1] && v >= r[i + 1]);
  return at + (r[at - 1] - r[at + 1]) / (2 * (r[at - 1] - 2 * r[at] + r[at + 1]));
}

describe('Psycle songs at every sample rate', () => {
  it('sounds a sampler note at one pitch at 44100 and 48000 Hz', async () => {
    const key = await cpsycleKeyCopy(new Uint8Array(song('8bit05.psy')), 5, 61);
    if (typeof key === 'number') throw new Error(`no key copy (${key})`);
    const hz: number[] = [];
    for (const rate of [44100, 48000]) hz.push(rate / period((await play(key.slice().buffer, rate, 0.4)).left.subarray(3000)));
    console.log(`[psycle] note at 44100: ${hz[0].toFixed(2)} Hz, at 48000: ${hz[1].toFixed(2)} Hz`);
    // Psycle's own driver runs at 44100, where this note is 100.8 Hz
    expect(hz[0]).toBeCloseTo(100.8, 0);
    expect(Math.abs(12 * Math.log2(hz[1] / hz[0]))).toBeLessThan(0.05);
  }, 60_000);

  it.each(SONGS.flatMap((s) => [44100, 48000].map((rate) => ({ ...s, rate }))))('$file at $rate Hz: a row lasts what the importer shows', async ({ file, bpm, lines, rate }) => {
    const rowFrames = 60 * rate / (bpm * lines);
    const { rows } = await play(song(file), rate, 12);
    const per = (rows.at(-1)! - rows[0]) / (rows.length - 1);
    console.log(`[psycle] ${file} at ${rate}: ${rows.length} rows of ${per.toFixed(1)} frames, want ${rowFrames.toFixed(1)}`);
    expect(rows.length).toBeGreaterThan(100);
    expect(Math.abs(rows.at(-1)! - rows[0] - (rows.length - 1) * rowFrames)).toBeLessThanOrEqual(2 * BLOCK);
  }, 60_000);

  it.each(SONGS)('$file shows its own tempo', async ({ file, bpm, lines, shown }) => {
    const parsed = await parser.parsePsycleFile(song(file), file);
    expect({ speed: parsed.initialSpeed, bpm: parsed.initialBPM }).toEqual(shown);
    expect(parsed.initialSpeed * 2.5 / parsed.initialBPM).toBeCloseTo(60 / (bpm * lines), 9);
  });

  it('keeps every row length inside the transport\'s limits', () => {
    for (let lines = 1; lines <= 31; lines++) for (const bpm of [32, 125, 300, 999]) {
      const t = parser.psycleTransportTempo(bpm, lines);
      expect(Number.isInteger(t.speed) && t.speed >= 1 && t.speed <= 31, `${bpm} x ${lines}: speed ${t.speed}`).toBe(true);
      expect(t.bpm, `${bpm} x ${lines}`).toBeGreaterThanOrEqual(20);
      if (bpm * lines <= 999 * 24) expect(t.bpm, `${bpm} x ${lines}`).toBeLessThanOrEqual(999);
      if (bpm * lines <= 255 * 24) expect(t.speed * 2.5 / t.bpm, `${bpm} x ${lines}`).toBeCloseTo(60 / (bpm * lines), 9);
    }
  });
});
