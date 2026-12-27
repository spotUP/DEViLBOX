/**
 * PreTracker, sc68 and PxTone songs play at the same speed and pitch whatever rate the audio device runs at.
 *
 * All three cores rendered at a fixed 48000 Hz, so the samples were the same at every device rate: 0.92 times the
 * speed and pitch at 44100 Hz, twice at 96000 Hz.
 *
 * Runs the shipped worklets with their own wasm for 10 seconds of output per rate.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

interface Wasm {
  _player_get_position(): number; _player_get_row(): number;
  _pxtone_get_now_clock(): number;
}
interface Processor {
  port: { postMessage: (m: { type: string; events?: Int32Array }) => void }; module: Wasm;
  handleMessage(data: unknown): Promise<void>;
  process(inputs: unknown[], outputs: Float32Array[][], params: unknown): boolean;
}

const ROOT = resolve(__dirname, '../../..');
const SECONDS = 10;
const RATES = [32000, 44100, 48000, 96000, 192000];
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
  await import('../../../public/pretracker/PreTracker.worklet.js');
  // @ts-expect-error plain JS worklet, no types
  await import('../../../public/sc68/Sc68.worklet.js');
  // @ts-expect-error plain JS worklet, no types
  await import('../../../public/pxtone/Pxtone.worklet.js');
});

afterAll(() => {
  for (const [n, d] of before) {
    if (d) Object.defineProperty(globalThis, n, d);
    else delete g[n];
  }
});

const PLAYERS = {
  PreTracker: { processor: 'pretracker-processor', base: 'public/pretracker/Pretracker', song: 'pretracker/the little things.prt' },
  sc68: { processor: 'sc68-processor', base: 'public/sc68/Sc68', song: 'sc68/aprentice title.sc68' },
  PxTone: { processor: 'pxtone-processor', base: 'public/pxtone/Pxtone', song: 'piston-collage/obj1263-1.ptcop' },
};
type Player = keyof typeof PLAYERS;

/** Rows (PreTracker) or song clocks (PxTone) passed. The sc68 core exports no position; its audio is compared instead. */
function progressCounter(name: Player, p: Processor): () => number {
  let last = '';
  let lastClock = 0;
  let count = 0;
  return () => {
    if (name === 'PreTracker') {
      const now = `${p.module._player_get_position()}/${p.module._player_get_row()}`;
      if (now !== last) count++;
      last = now;
    } else if (name === 'PxTone') {
      const clock = p.module._pxtone_get_now_clock();
      count += Math.max(0, clock - lastClock); // less than nothing when the song loops
      lastClock = clock;
    }
    return count;
  };
}

async function open(name: Player, rate: number, loads = 1): Promise<{ p: Processor; messages: { type: string; events?: Int32Array }[] }> {
  const e = PLAYERS[name];
  g.sampleRate = rate;
  const p = new ctors[e.processor]();
  const messages: { type: string; events?: Int32Array }[] = [];
  p.port.postMessage = (m) => { messages.push(m); };
  await p.handleMessage({
    type: 'init', sampleRate: rate, wasmBinary: new Uint8Array(readFileSync(resolve(ROOT, `${e.base}.wasm`))),
    jsCode: readFileSync(resolve(ROOT, `${e.base}.js`), 'utf8'),
  });
  for (let i = 0; i < loads; i++) {
    if (i > 0) run(name, p, rate, 1);
    await p.handleMessage({ type: 'loadModule', moduleData: new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs', e.song))).buffer });
    await p.handleMessage({ type: 'play' });
  }
  expect(messages.filter((m) => m.type === 'moduleLoaded')).toHaveLength(loads);
  return { p, messages };
}

function run(name: Player, p: Processor, rate: number, seconds: number) {
  const blocks = Math.round((seconds * rate) / 128);
  const left = new Float32Array(blocks * 128);
  const progress = progressCounter(name, p);
  progress();
  const start = progress();
  for (let b = 0; b < blocks; b++) {
    p.process([], [[left.subarray(b * 128, (b + 1) * 128), new Float32Array(128)]], {});
    progress();
  }
  return { progress: progress() - start, left };
}

/** Level of every 20 ms, and the number of times the wave below 500 Hz changes sign. */
function measure(left: Float32Array, rate: number) {
  const windows = new Float64Array(SECONDS * 50 - 1);
  const k = 1 - Math.exp((-2 * Math.PI * 500) / rate);
  const slow = 1 - Math.exp((-2 * Math.PI * 20) / rate);
  let low = 0, dc = 0, crossings = 0, sign = false;
  for (let i = 0; i < left.length; i++) {
    low += k * (left[i] - low);
    dc += slow * (low - dc);
    if (low - dc > 0 !== sign) { sign = !sign; crossings++; }
    const w = Math.floor((i * 50) / rate);
    if (w < windows.length) windows[w] += ((low - dc) * (low - dc) * 50) / rate;
  }
  return { levels: windows.map(Math.sqrt), crossings };
}

function correlation(a: Float64Array, b: Float64Array): number {
  const mean = (x: Float64Array) => x.reduce((s, v) => s + v, 0) / x.length;
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return ab / Math.sqrt(aa * bb);
}

describe.each(Object.keys(PLAYERS) as Player[])('%s on any audio device', { timeout: 180_000 }, (name) => {
  it.each([1, 2])('plays the same stretch of song at the same pitch in 10 s (load %i)', async (loads) => {
    const results = [];
    for (const rate of RATES) {
      const { p } = await open(name, rate, loads);
      const { progress, left } = run(name, p, rate, SECONDS);
      results.push({ rate, progress, ...measure(left, rate) });
    }
    const ref = results.find((r) => r.rate === 48000)!;
    const table = results.map((r) => ({
      rate: r.rate, progress: r.progress, crossings: r.crossings, sameLevels: +correlation(r.levels, ref.levels).toFixed(4),
    }));
    console.info(`${name}, load ${loads}: ${JSON.stringify(table)}`);
    expect(Math.max(...ref.levels)).toBeGreaterThan(0.01);
    if (name !== 'sc68') expect(ref.progress).toBeGreaterThan(40);
    for (const r of table) {
      expect(Math.abs(r.progress - ref.progress), `song progress at ${r.rate} Hz`).toBeLessThanOrEqual(Math.max(1, ref.progress * 0.005));
      expect(Math.abs(r.crossings / ref.crossings - 1), `pitch at ${r.rate} Hz`).toBeLessThan(0.04);
      expect(r.sameLevels, `loudness over time at ${r.rate} Hz against 48000 Hz`).toBeGreaterThan(0.95);
    }
  });
});

it('PxTone: an edit while playing continues at the clock it was at, at 96000 Hz', async () => {
  const { p, messages } = await open('PxTone', 96000);
  run('PxTone', p, 96000, 3);
  const clock = p.module._pxtone_get_now_clock();
  await p.handleMessage({ type: 'getEvents' });
  await p.handleMessage({ type: 'setEvents', events: messages.find((m) => m.type === 'events')!.events!.buffer });
  expect(clock).toBeGreaterThan(0);
  expect(Math.abs(p.module._pxtone_get_now_clock() - clock)).toBeLessThanOrEqual(2);
});
