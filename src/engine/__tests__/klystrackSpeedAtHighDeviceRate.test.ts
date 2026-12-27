// @vitest-environment node
/**
 * Klystrack played fast and high on an 88200 or 96000 Hz device: cyd_init takes the rate as a Uint16, so 96000 became 30464.
 * Runs the real worklet and the shipped WASM at the three common device rates.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultWASMTransform } from '@engine/wasm/WASMSingletonBase';

const ROOT = resolve(__dirname, '../../..');
const RATES = [44100, 48000, 96000];
type Proc = { port: { onmessage: (e: { data: unknown }) => unknown }; process(i: unknown[], o: Float32Array[][], p: object): boolean };
const g = globalThis as Record<string, unknown>;
const NAMES = ['AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'currentTime', 'require', '__dirname'];
const before = NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(g, name)] as const);
const ctors: Record<string, new () => Proc> = {};
beforeAll(() => {
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (name: string, ctor: new () => Proc) => { ctors[name] = ctor; };
  g.require = createRequire(import.meta.url);
  g.__dirname = ROOT;
});
afterAll(() => {
  for (const [name, descriptor] of before) {
    if (descriptor) Object.defineProperty(g, name, descriptor); else delete g[name];
  }
});
const settle = () => new Promise((done) => setTimeout(done, 60));

async function start(file: string, processor: string, rate: number, setup: object[]) {
  g.sampleRate = rate;
  g.currentTime = 0;
  await import(/* @vite-ignore */ resolve(ROOT, `public/${file}.worklet.js`));
  const proc = new ctors[processor]();
  const send = async (data: object) => { await proc.port.onmessage({ data }); await settle(); };
  await send({
    type: 'init', sampleRate: rate, wasmBinary: new Uint8Array(readFileSync(resolve(ROOT, `public/${file}.wasm`))).buffer,
    jsCode: defaultWASMTransform(readFileSync(resolve(ROOT, `public/${file}.js`), 'utf8')),
  });
  await settle();
  for (const message of setup) await send(message);
  const render = (seconds: number) => {
    const sound = new Float32Array(Math.round(seconds * rate / 128) * 128);
    for (let i = 0; i < sound.length; i += 128) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process([[]], [out], {});
      sound.set(out[0], i);
      g.currentTime = (g.currentTime as number) + 128 / rate;
    }
    return sound;
  };
  return { send, render };
}

describe('Klystrack', () => {
  it('plays a song at the same level over time at 48000 and 96000 Hz', async () => {
    const envelopes: number[][] = [];
    const song = new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs/klystrack/Ocean Loader III.kt'))).buffer;
    for (const rate of RATES) {
      const { render } = await start('klystrack/Klystrack', 'klystrack-processor', rate, [{ type: 'loadSong', buffer: song.slice(0) }, { type: 'play' }]);
      const sound = render(6), block = rate / 20;
      envelopes.push(Array.from({ length: 118 }, (_, k) => {
        const part = sound.subarray(k * block, (k + 1) * block);
        return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / block);
      }));
    }
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    const match = (a: number[], b: number[]) => {
      const ma = mean(a), mb = mean(b);
      const sum = (f: (i: number) => number) => a.reduce((s, _, i) => s + f(i), 0);
      return sum((i) => (a[i] - ma) * (b[i] - mb)) / Math.sqrt(sum((i) => (a[i] - ma) ** 2) * sum((i) => (b[i] - mb) ** 2));
    };
    expect(match(envelopes[1], envelopes[0])).toBeGreaterThan(0.8);
    expect(match(envelopes[1], envelopes[2])).toBeGreaterThan(0.8);
  }, 60_000);
});
