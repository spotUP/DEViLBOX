// @vitest-environment node
/**
 * MAME chip synths kept a pitch or an envelope counted in output samples, so both followed the device rate.
 * Runs the real worklet and the shipped WASM at the three common device rates.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultWASMTransform } from '@engine/wasm/WASMSingletonBase';

const ROOT = resolve(__dirname, '../../../..');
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
    jsCode: defaultWASMTransform(readFileSync(resolve(ROOT, `public/${file}.js`), 'utf8').replaceAll('import.meta.url', '"file:///chip.js"')),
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

const chip = (name: string, rate: number, setup: object[] = []) => start(`mame/${name}`, `${name.toLowerCase()}-processor`, rate, setup);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

/** The strongest tone between 60 and 2000 Hz, to half a hertz. */
function pitch(sound: Float32Array, rate: number): number {
  const part = sound.subarray(Math.round(0.1 * rate), Math.round(0.5 * rate));
  let best = 0, at = 0;
  for (let hz = 60; hz < 2000; hz += 0.5) {
    let re = 0, im = 0;
    for (let i = 0; i < part.length; i++) {
      const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / part.length), angle = 2 * Math.PI * hz * i / rate;
      re += part[i] * window * Math.cos(angle); im += part[i] * window * Math.sin(angle);
    }
    const size = Math.hypot(re, im) / part.length;
    if (size > best) { best = size; at = hz; }
  }
  expect(best).toBeGreaterThan(1e-4);
  return at;
}

/** Milliseconds until the sound has dropped to a tenth of its start. */
function releaseMs(sound: Float32Array, rate: number): number {
  const block = Math.round(rate / 200), level: number[] = [];
  for (let i = 0; i + block <= sound.length; i += block) level.push(Math.sqrt(sound.subarray(i, i + block).reduce((s, v) => s + v * v, 0) / block));
  const end = level.findIndex((v) => v < level[0] / 10);
  expect(end).toBeGreaterThan(0);
  return end * 5;
}

const SINE_8 = Uint8Array.from({ length: 65536 }, (_, i) => Math.round(100 * Math.sin(2 * Math.PI * i / 64)) & 255);
const SINE_16 = Int16Array.from({ length: 32768 }, (_, i) => Math.round(20000 * Math.sin(2 * Math.PI * i / 100)));
const SLOW_SINE = Int16Array.from({ length: 32768 }, (_, i) => Math.round(20000 * Math.sin(2 * Math.PI * i / 400)));

describe('pitch at any device rate', () => {
  it.each([
    ['K054539', 57, () => [
      { type: 'loadROM', offset: 0, size: SINE_8.length, data: SINE_8.slice().buffer },
      ...Array.from({ length: 8 }, (_, channel) => ({ type: 'configureChannel', channel, startAddr: 0, loopAddr: 0, sampleType: 0, loopEnable: true, reverse: false })),
    ], 375],
    ['ZSG2', 57, () => [{ type: 'loadSample', data: SLOW_SINE.slice().buffer }], null],
    ['ZSG2', 72, () => [{ type: 'loadSample', data: SLOW_SINE.slice().buffer }], null],
    ['SNKWave', 57, () => [], 220],
    ['SNKWave', 45, () => [], 110],
  ] as Array<[string, number, () => object[], number | null]>)('%s note %i', async (name, note, setup, wanted) => {
    const heard: number[] = [];
    for (const rate of RATES) {
      const { send, render } = await chip(name, rate, setup());
      await send({ type: 'noteOn', note, velocity: 100 });
      heard.push(pitch(render(0.6), rate));
    }
    for (const hz of heard) expect(Math.abs(cents(hz, wanted ?? heard[1]))).toBeLessThan(15);
  }, 60_000);
});

describe('release time at any device rate', () => {
  it.each(['FZ', 'UPD931', 'YMOPQ', 'HC55516', 'S14001A', 'SP0250', 'VLM5030', 'Votrax', 'TMS36XX', 'SNKWave'])('%s', async (name) => {
    const heard: number[] = [];
    for (const rate of RATES) {
      const { send, render } = await chip(name, rate, name === 'FZ' ? [{ type: 'loadSample', data: SINE_16.slice().buffer, sampleRate: 44100, baseNote: 60 }] : []);
      await send({ type: 'noteOn', note: 57, velocity: 100 });
      render(1.2);
      await send({ type: 'noteOff', note: 57 });
      heard.push(releaseMs(render(1.2), rate));
    }
    for (const ms of heard) expect(Math.abs(ms - heard[1])).toBeLessThanOrEqual(Math.max(5, heard[1] * 0.05));
  }, 60_000);
});
