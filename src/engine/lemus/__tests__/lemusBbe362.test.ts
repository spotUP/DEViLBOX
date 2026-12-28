/** The BBE 362 of lemus as an effect: the shipped wasm against its table, each control, both channels, and the shared worklet. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BBE362_PARAMS, BBE362_PRESETS, bbe362Lamps, type Bbe362ParamKey } from '../lemusEffects';
import { startWorklet } from '../../__tests__/workletHarness';

const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/lemus');
const index = (key: string) => BBE362_PARAMS.findIndex((p) => p.key === key);

interface LemusModule {
  _lemus_create(rate: number, seed: number): number;
  _lemus_get_num_params(): number;
  _lemus_param_name(i: number): number;
  _lemus_param_min(i: number): number;
  _lemus_param_max(i: number): number;
  _lemus_param_default(i: number): number;
  _lemus_param_continuous(i: number): number;
  _lemus_set_param(i: number, v: number): void;
  _lemus_process(input: number, l: number, r: number, n: number): void;
  _lemus_lamps(): number;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}
const factory = new Function(`${readFileSync(resolve(dir, 'bbe362.js'), 'utf8')}\nreturn createLemus;`)() as (o: object) => Promise<LemusModule>;
const wasmBinary = readFileSync(resolve(dir, 'bbe362.wasm'));

type Values = Partial<Record<Bbe362ParamKey, number>>;
type Signal = (sample: number) => number;
const sine = (hz: number, level: number): Signal => (i) => level * Math.sin((2 * Math.PI * hz * i) / RATE);
const silence: Signal = () => 0;
/** Low, middle and high together, so that each control has something to move */
const chord: Signal = (i) => sine(60, 0.1)(i) + sine(1000, 0.05)(i) + sine(6000, 0.05)(i);

/** One unit with fixed hiss */
async function make(values: Values = {}) {
  const m = await factory({ wasmBinary });
  expect(m._lemus_create(RATE, 0)).toBe(0);
  const input = m._malloc(BLOCK * 8), l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4);
  const set = (v: Values) => Object.entries(v).forEach(([k, x]) => m._lemus_set_param(index(k), x));
  set(values);
  let clock = 0;
  return {
    m, set,
    lamps: () => bbe362Lamps(m._lemus_lamps()),
    render(seconds: number, left: Signal, right: Signal = left): [Float32Array, Float32Array] {
      const n = Math.ceil((seconds * RATE) / BLOCK) * BLOCK;
      const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
      for (let at = 0; at < n; at += BLOCK, clock += BLOCK) {
        for (let i = 0; i < BLOCK; i++) {
          m.HEAPF32[(input >> 2) + i] = left(clock + i);
          m.HEAPF32[(input >> 2) + BLOCK + i] = right(clock + i);
        }
        m._lemus_process(input, l, r, BLOCK);
        out[0].set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), at);
        out[1].set(m.HEAPF32.subarray(r >> 2, (r >> 2) + BLOCK), at);
      }
      return out;
    },
  };
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Level of one frequency over the last half second, dB of full scale */
function toneDb(x: Float32Array, hz: number): number {
  const n = RATE / 2, from = x.length - n;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * hz * i) / RATE; re += x[from + i] * Math.cos(a); im += x[from + i] * Math.sin(a); }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / n);
}

describe('BBE 362', () => {
  it('has the table of the shipped wasm', async () => {
    const { m } = await make();
    expect(m._lemus_get_num_params()).toBe(BBE362_PARAMS.length);
    BBE362_PARAMS.forEach((p, i) => {
      expect([m.UTF8ToString(m._lemus_param_name(i)), m._lemus_param_min(i), m._lemus_param_max(i), m._lemus_param_default(i), m._lemus_param_continuous(i)])
        .toEqual([p.label, p.min, p.max, p.def, 'step' in p ? 0 : 1]);
    });
  });

  it.each(BBE362_PARAMS.map((p) => [p.key, p] as const))('%s changes the sound', async (key, p) => {
    const plain = (await make()).render(0.5, chord)[0];
    for (const value of [p.min, p.max]) {
      if (value === p.def) continue;
      const out = (await make({ [key]: value })).render(0.5, chord)[0];
      expect(out.every(Number.isFinite)).toBe(true);
      expect(peak(out.map((v, i) => v - plain[i])), `${key} = ${value}`).toBeGreaterThan(0.005);
    }
  });

  it('lifts the lows with Lo Contour and the highs with Process, and moves no frequency', async () => {
    const levels = async (v: Values) => { const x = (await make(v)).render(1.5, chord)[0]; return [toneDb(x, 60), toneDb(x, 6000), toneDb(x, 1030)]; };
    const low = await levels({ lo: 1, process: 1 }), contour = await levels({ lo: 9, process: 1 }), process = await levels({ lo: 1, process: 9 });
    expect(contour[0] - low[0]).toBeGreaterThan(3);
    expect(Math.abs(contour[1] - low[1])).toBeLessThan(1);
    expect(process[1] - low[1]).toBeGreaterThan(3);
    expect(Math.abs(process[0] - low[0])).toBeLessThan(1);
    // Next to the 1 kHz tone there is nothing: the tone did not shift
    expect(process[2]).toBeLessThan(-70);
  });

  it('has presets that differ, keep the level of the dry sound and stay clear of the Clip lamp (owner 2026-12-28: "The new fx has no presets")', async () => {
    const measured = [];
    for (const { name, values } of BBE362_PRESETS) {
      const unit = await make(values);
      const x = unit.render(1.5, chord)[0];
      const { clipA } = unit.lamps();
      measured.push({ name, bands: [60, 1000, 6000].map((hz) => toneDb(x, hz)), rms: 10 * Math.log10(x.subarray(RATE).reduce((s, v) => s + v * v, 0) / (x.length - RATE)), clipA });
    }
    const dry = 10 * Math.log10((0.1 ** 2 + 0.05 ** 2 + 0.05 ** 2) / 2);
    if (process.env.BBE_REPORT) console.log(measured.map((m) => `${m.name}: ${m.bands.map((b) => b.toFixed(1)).join(' ')} level ${(m.rms - dry).toFixed(1)}`).join('\n'));
    expect(measured.length).toBeGreaterThanOrEqual(10);
    for (const [i, a] of measured.entries()) {
      expect(Math.abs(a.rms - dry), `${a.name} against the dry level`).toBeLessThan(4);
      expect(a.clipA, `${a.name} lights Clip`).toBe(0);
      for (const b of measured.slice(i + 1)) {
        // The shape counts, not the level: low and high against the middle
        const shape = (m: typeof a) => [m.bands[0] - m.bands[1], m.bands[2] - m.bands[1]];
        expect(Math.max(...shape(a).map((v, k) => Math.abs(v - shape(b)[k]))), `${a.name} / ${b.name}`).toBeGreaterThan(0.8);
      }
    }
  });

  it('passes the signal through unchanged in level with Function out', async () => {
    const x = (await make({ function: 0, lo: 9, process: 9 })).render(1.5, chord)[0];
    expect(toneDb(x, 60)).toBeCloseTo(-20, 0);
    expect(toneDb(x, 1000)).toBeCloseTo(-26, 0);
    expect(toneDb(x, 6000)).toBeCloseTo(-26, 0);
  });

  it('keeps left and right apart, and two units apart', async () => {
    const a = await make(), b = await make();
    const [left, right] = a.render(1, sine(1000, 0.2), silence);
    expect(peak(left)).toBeGreaterThan(0.1);
    expect(peak(right.subarray(RATE / 2))).toBeLessThan(0.001);
    const swapped = b.render(1, silence, sine(1000, 0.2));
    expect(peak(swapped[1])).toBeGreaterThan(0.1);
    expect(peak(swapped[0].subarray(RATE / 2))).toBeLessThan(0.001);
  });

  it('falls silent and dark with Power off, and comes back', async () => {
    const unit = await make();
    unit.render(0.5, chord);
    unit.set({ power: 0 });
    unit.render(2, chord);
    expect(peak(unit.render(0.2, chord)[0])).toBe(0);
    expect(unit.lamps()).toEqual({ clipA: 0, clipB: 0, functionIn: false, functionOut: false });
    unit.set({ power: 1 });
    unit.render(1, chord);
    expect(peak(unit.render(0.2, chord)[0])).toBeGreaterThan(0.1);
    // A song saved with Power off starts silent
    expect(peak((await make({ power: 0 })).render(0.2, chord)[0])).toBe(0);
  });

  it('lights Function green or red, and each channel its own Clip lamp', async () => {
    const unit = await make({ process: 9 });
    unit.render(0.5, sine(5000, 0.05));
    expect(unit.lamps()).toEqual({ clipA: 0, clipB: 0, functionIn: true, functionOut: false });
    unit.set({ function: 0 });
    unit.render(0.2, silence);
    expect(unit.lamps()).toMatchObject({ functionIn: false, functionOut: true });
    unit.set({ function: 1, input: 24 });
    unit.render(0.5, sine(5000, 0.9), silence);
    expect(unit.lamps().clipA).toBeGreaterThan(0.5);
    expect(unit.lamps().clipB).toBe(0);
  });

  it('wakes from its sleep on silence at the first sample', async () => {
    const rested = await make(), fresh = await make();
    rested.render(4, silence);
    const a = rested.render(0.1, () => 0.2)[0], b = fresh.render(0.1, () => 0.2)[0];
    expect(peak(a.map((v, i) => v - b[i]))).toBeLessThan(0.001);
  });

  it('gets both channels from the shared worklet', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'bbe362');
    await send({ type: 'setParams', values: BBE362_PARAMS.map((p) => p.def) });
    const run = (stereo: boolean) => {
      let out: Float32Array[] = [];
      for (let b = 0; b < 200; b++) {
        const tone = Float32Array.from({ length: BLOCK }, (_, i) => sine(1000, 0.2)(b * BLOCK + i));
        out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([stereo ? [tone, new Float32Array(BLOCK)] : [tone]], [out]);
      }
      return out;
    };
    const [left, right] = run(true);
    expect(peak(left)).toBeGreaterThan(0.1);
    expect(peak(right)).toBeLessThan(0.01);
    // A mono source feeds both inputs
    const mono = run(false);
    expect(same(mono[0], mono[1])).toBe(false); // each channel has its own hiss
    expect(peak(mono[1])).toBeGreaterThan(0.1);
    const lamps = posted.filter((m) => m.type === 'lamps') as Array<{ lamps?: number }>;
    expect(bbe362Lamps(lamps.at(-1)?.lamps ?? 0).functionIn).toBe(true);
  });
});
