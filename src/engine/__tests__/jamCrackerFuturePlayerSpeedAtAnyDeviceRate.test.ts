/**
 * JamCracker and Future Player songs play at the same speed and pitch whatever rate the audio device runs at.
 *
 * Both worklets resampled the replayer's 28150 Hz to a fixed 48000 Hz, so the samples were the same at every device
 * rate: 0.92 times the speed and pitch at 44100 Hz, twice at 96000 Hz.
 *
 * Runs the shipped worklets with their own wasm and counts the player's ticks in 10 seconds of output.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

interface Wasm {
  _jc_render(ptr: number, frames: number): void;
  _jc_get_song_pos(): number; _jc_get_row(): number; _jc_get_tick(): number;
  _fp_wasm_get_ticks_played(): number;
}
interface Processor {
  port: { onmessage: (e: { data: unknown }) => void }; wasm: Wasm; tuneLoaded: boolean;
  handleMessage(data: unknown): Promise<void>;
  process(inputs: unknown[], outputs: Float32Array[][], params: unknown): boolean;
}
type Start = 'first load' | 'second load' | 'restart';

const ROOT = resolve(__dirname, '../../..');
const SECONDS = 10;
const ctors: Record<string, new () => Processor> = {};
const g = globalThis as Record<string, unknown>;
const NAMES = ['AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentTime', 'require', '__dirname'];
const before = new Map(NAMES.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]));

beforeAll(async () => {
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (name: string, c: new () => Processor) => { ctors[name] = c; };
  g.currentTime = 0;
  // The emscripten glue takes its node path here, which wants these two.
  g.require = createRequire(import.meta.url);
  g.__dirname = ROOT;
  // @ts-expect-error plain JS worklet, no types
  await import('../../../public/jamcracker/JamCracker.worklet.js');
  // @ts-expect-error plain JS worklet, no types
  await import('../../../public/futureplayer/FuturePlayer.worklet.js');
});

afterAll(() => {
  for (const [n, d] of before) {
    if (d) Object.defineProperty(globalThis, n, d);
    else delete g[n];
  }
});

const ENGINES = {
  JamCracker: { processor: 'jamcracker-processor', base: 'public/jamcracker/JamCracker', song: 'jamcracker/analogue_vibes.jam' },
  'Future Player': { processor: 'futureplayer-processor', base: 'public/futureplayer/FuturePlayer', song: 'future-player/hybris.fp' },
};

/** A counter of the player's ticks. JamCracker exports none: its render call is cut into pieces shorter than a tick and the position watched. */
function tickCounter(p: Processor): () => number {
  const w = p.wasm;
  if (typeof w._fp_wasm_get_ticks_played === 'function') return () => w._fp_wasm_get_ticks_played();
  const render = w._jc_render;
  let ticks = 0;
  let last = '';
  w._jc_render = (ptr, frames) => {
    for (let at = 0; at < frames; at += 64) {
      render(ptr + at * 8, Math.min(64, frames - at));
      const now = `${w._jc_get_song_pos()}/${w._jc_get_row()}/${w._jc_get_tick()}`;
      if (now !== last) ticks++;
      last = now;
    }
  };
  return () => ticks;
}

function run(p: Processor, rate: number, seconds: number): Float32Array {
  const blocks = Math.round((seconds * rate) / 128);
  const left = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) p.process([], [[left.subarray(b * 128, (b + 1) * 128), new Float32Array(128)]], {});
  return left;
}

async function play(name: keyof typeof ENGINES, rate: number, start: Start) {
  const e = ENGINES[name];
  g.sampleRate = rate;
  const p = new ctors[e.processor]();
  const wasmBinary = new Uint8Array(readFileSync(resolve(ROOT, `${e.base}.wasm`)));
  await p.handleMessage({ type: 'init', sampleRate: rate, wasmBinary, jsCode: readFileSync(resolve(ROOT, `${e.base}.js`), 'utf8') });
  const load = async () => {
    await p.handleMessage({ type: 'loadTune', buffer: new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs', e.song))).buffer });
    expect(p.tuneLoaded).toBe(true);
    await p.handleMessage({ type: 'play' });
  };
  const count = tickCounter(p);
  await load();
  if (start !== 'first load') {
    run(p, rate, 1);
    await p.handleMessage({ type: 'stop' });
    if (start === 'second load') await load();
    else await p.handleMessage({ type: 'play' });
  }
  const from = count();
  const left = run(p, rate, SECONDS);
  return { ticks: count() - from, left };
}

describe.each(Object.keys(ENGINES) as (keyof typeof ENGINES)[])('%s on any audio device', { timeout: 120_000 }, (name) => {
  it.each(['first load', 'second load', 'restart'] as Start[])('plays the same number of ticks in 10 s after a %s', async (start) => {
    const reference = (await play(name, 48000, start)).ticks;
    expect(reference).toBeGreaterThan(SECONDS * 40);
    const counts: Record<number, number> = {};
    for (const rate of [32000, 44100, 48000, 96000, 192000]) counts[rate] = (await play(name, rate, start)).ticks;
    console.info(`${name}, ${start}: ticks in ${SECONDS} s ${JSON.stringify(counts)}`);
    // The worklet reads up to 1024 frames (two ticks) ahead.
    for (const [rate, ticks] of Object.entries(counts)) expect(Math.abs(ticks - reference), `${ticks} ticks at ${rate} Hz, ${reference} at 48000 Hz`).toBeLessThanOrEqual(2);
  });

  it('keeps the pitch: every second sample at 96000 Hz is the sample at 48000 Hz', async () => {
    const at48 = (await play(name, 48000, 'first load')).left;
    const at96 = (await play(name, 96000, 'first load')).left;
    let worst = 0;
    let peak = 0;
    for (let i = 0; i < at48.length && i * 2 < at96.length; i++) {
      worst = Math.max(worst, Math.abs(at48[i] - at96[i * 2]));
      peak = Math.max(peak, Math.abs(at48[i]));
    }
    expect(peak).toBeGreaterThan(0.01);
    expect(worst).toBeLessThan(peak * 1e-3);
  });
});
