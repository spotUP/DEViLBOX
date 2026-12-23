/**
 * Clouds and Warps offline render: the real worklet and WASM (public/clouds-warps) run headless on a chord.
 * Every mode sounds, stays finite and differs from the others; freeze, trigger, memories and disposal work.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, type WorkletProc } from '@/engine/__tests__/workletHarness';
import { CLOUDS_PARAMS, CLOUDS_PRESETS, WARPS_PARAMS, WARPS_PRESETS, type CloudsParamKey, type WarpsParamKey } from '@constants/cloudsWarps';

const BLOCK = 128;
type Values = Record<string, number>;

async function start(module: 0 | 1, values: Values, rate = 48000) {
  let Processor!: new () => WorkletProc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: (m: { type: string; error?: string }) => { if (m.type === 'error') throw new Error(m.error); }, onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => WorkletProc) => { Processor = cls; },
    sampleRate: rate, currentTime: 0,
  };
  const file = (ext: string) => resolve(ROOT, `public/clouds-warps/CloudsWarps${ext}`);
  new Function(...Object.keys(scope), readFileSync(file('.worklet.js'), 'utf8'))(...Object.values(scope));
  const proc = new Processor();
  const handle = (data: unknown) => (proc.handleMessage as (e: { data: unknown }) => Promise<void>).call(proc, { data });
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // keep Emscripten off its Node path
  try {
    const jsCode = readFileSync(file('.js'), 'utf8').replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
    await handle({ type: 'init', module, wasmBinary: readFileSync(file('.wasm')), jsCode });
  } finally { Object.defineProperty(process, 'versions', versions); }
  const params: readonly { key: string; def: number }[] = module ? WARPS_PARAMS : CLOUDS_PARAMS;
  const set = async (v: Values) => {
    for (const [key, value] of Object.entries(v)) await handle({ type: 'parameter', paramId: params.findIndex((p) => p.key === key), value });
  };
  await set({ ...Object.fromEntries(params.map((p) => [p.key, p.def])), ...values });
  let at = 0;
  /** `seconds` of a chord (or silence) through the module; left and right output, one after the other. */
  const run = (seconds: number, sound = true): Float32Array => {
    const blocks = Math.ceil(seconds * rate / BLOCK);
    const out = new Float32Array(blocks * BLOCK * 2);
    const l = new Float32Array(BLOCK); const r = new Float32Array(BLOCK);
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < BLOCK; i++, at++) {
        const t = at / rate; const level = sound ? 0.25 * Math.exp(-3 * (t % 0.5)) : 0;
        l[i] = level * (Math.sin(1382 * t) + Math.sin(2073 * t)); r[i] = level * (Math.sin(1382 * t) + Math.sin(3286 * t));
      }
      const o = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      proc.process(sound ? [[l, r]] : [[]], [o]);
      out.set(o[0], b * BLOCK); out.set(o[1], (blocks + b) * BLOCK);
    }
    return out;
  };
  return { proc, handle, set, run };
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** Level of the difference over the level of the first signal. */
const difference = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / rms(a);
const healthy = (x: Float32Array, name: string) => {
  expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), `${name} finite and in range`).toBe(true);
  expect(rms(x), `${name} level`).toBeGreaterThan(0.005);
};
const allDiffer = (renders: Map<string, Float32Array>) => {
  const list = [...renders];
  list.forEach(([a, x], i) => list.slice(i + 1).forEach(([b, y]) => expect(difference(x, y), `${a} against ${b}`).toBeGreaterThan(0.05)));
};
const clouds = (v: Partial<Record<CloudsParamKey, number>>, rate?: number) => start(0, v, rate);
const warps = (v: Partial<Record<WarpsParamKey, number>>, rate?: number) => start(1, v, rate);

describe('Clouds', () => {
  for (const rate of [44100, 48000]) {
    it(`all four modes in all four qualities sound and differ at ${rate} Hz`, async () => {
      const renders = new Map<string, Float32Array>();
      for (let playbackMode = 0; playbackMode < 4; playbackMode++) {
        for (let quality = 0; quality < 4; quality++) {
          const c = await clouds({ playbackMode, quality, dryWet: 1, position: 0.2 }, rate);
          c.run(1.5);
          const x = c.run(1);
          healthy(x, `mode ${playbackMode} quality ${quality}`);
          renders.set(`mode ${playbackMode} quality ${quality}`, x);
        }
      }
      allDiffer(renders);
    }, 60000);
  }

  it('every preset sounds', async () => {
    for (const p of CLOUDS_PRESETS) { const c = await clouds(p.params); c.run(1.5); healthy(c.run(1), p.name); }
  }, 60000);

  it('every continuous parameter changes the sound', async () => {
    for (const key of ['position', 'size', 'pitch', 'density', 'texture', 'dryWet', 'stereoSpread', 'feedback', 'reverb', 'transpose', 'inputGain'] as const) {
      const p = CLOUDS_PARAMS.find((x) => x.key === key)!;
      const [low, high] = key === 'density' ? [0.65, 1] : [p.min + (p.max - p.min) * 0.1, p.max];
      const render = async (v: number) => { const c = await clouds({ dryWet: 1, [key]: v }); c.run(1.5); return c.run(1); };
      expect(difference(await render(high), await render(low)), key).toBeGreaterThan(0.05);
    }
  }, 60000);

  it('freeze holds the sound when the input stops; without it the sound ends', async () => {
    const tail = async (freeze: number) => {
      const c = await clouds({ dryWet: 1, reverb: 0 });
      c.run(1.5); await c.set({ freeze }); c.run(3, false);
      return rms(c.run(1, false));
    };
    expect(await tail(1)).toBeGreaterThan(0.005);
    expect(await tail(0)).toBeLessThan(0.0005);
  }, 60000);

  it('trigger plays a grain where density makes none', async () => {
    const level = async (trigger: number) => {
      const c = await clouds({ dryWet: 1, density: 0.5, reverb: 0 });
      c.run(1.5); await c.set({ trigger });
      return rms(c.run(0.5));
    };
    expect(await level(0)).toBeLessThan(0.0005);
    expect(await level(1)).toBeGreaterThan(0.002);
  }, 60000);

  it('a saved recording comes back from its memory, and an empty memory changes nothing', async () => {
    const c = await clouds({ dryWet: 1, reverb: 0, memory: 2 });
    c.run(1.5); await c.set({ save: 1 }); await c.set({ save: 0 });
    c.run(4, false);
    await c.set({ memory: 1, load: 1 }); await c.set({ load: 0 });
    expect(rms(c.run(1, false))).toBeLessThan(0.0005);
    await c.set({ memory: 2, load: 1 }); await c.set({ load: 0 }); c.run(0.5, false);
    expect(rms(c.run(1, false))).toBeGreaterThan(0.005);
  }, 60000);
});

describe('Warps', () => {
  it('every algorithm and the frequency shifter sound and differ', async () => {
    for (const rate of [44100, 48000]) {
      const renders = new Map<string, Float32Array>();
      const add = async (name: string, v: Partial<Record<WarpsParamKey, number>>) => {
        const w = await warps(v, rate); w.run(0.5); const x = w.run(1); healthy(x, `${name} at ${rate}`); renders.set(name, x);
      };
      for (const algorithm of [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.8, 1]) await add(`algorithm ${algorithm}`, { algorithm });
      await add('frequency shifter', { frequencyShifter: 1, algorithm: 0.7 });
      allDiffer(renders);
    }
  }, 60000);

  it('every oscillator shape sounds and differs, for the modulators and the vocoder', async () => {
    for (const algorithm of [0.25, 0.85]) {
      const renders = new Map<string, Float32Array>();
      for (let carrierShape = 0; carrierShape < 4; carrierShape++) {
        // The vocoder only passes bands that both signals hold: its oscillator goes down to the chord.
        const w = await warps({ algorithm, carrierShape, level1: 0.7, transpose: algorithm > 0.7 ? -24 : 0 }); w.run(0.5);
        const x = w.run(1); healthy(x, `shape ${carrierShape} algorithm ${algorithm}`); renders.set(`shape ${carrierShape} algorithm ${algorithm}`, x);
      }
      allDiffer(renders);
    }
  }, 60000);

  it('timbre, both drives, transpose and both routings change the sound; every preset sounds', async () => {
    const render = async (v: Partial<Record<WarpsParamKey, number>>) => { const w = await warps({ level1: 0.6, ...v }); w.run(0.5); return w.run(1); };
    for (const [key, low, high, base] of [
      ['timbre', 0.1, 0.9, {}], ['level1', 0.3, 1, { carrierShape: 0 }], ['level2', 0.3, 1, {}], ['transpose', 0, 12, {}],
      ['inputRouting', 0, 1, { carrierShape: 0 }], ['outputRouting', 0, 1, {}], ['outputRouting', 1, 2, {}],
    ] as const) {
      expect(difference(await render({ ...base, [key]: high }), await render({ ...base, [key]: low })), key).toBeGreaterThan(0.05);
    }
    for (const p of WARPS_PRESETS) healthy(await render(p.params), p.name);
  }, 60000);
});

it('a disposed processor stops', async () => {
  const c = await clouds({});
  const out = [[new Float32Array(BLOCK), new Float32Array(BLOCK)]];
  expect(c.proc.process([[]], out)).toBe(true);
  await c.handle({ type: 'dispose' });
  expect(c.proc.process([[]], out)).toBe(false);
  await c.handle({ type: 'dispose' });
});
