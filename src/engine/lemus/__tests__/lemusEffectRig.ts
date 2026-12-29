/** Runs the shipped wasm of a lemus effect in Node, by the parameter keys of its table. */
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEMUS_EFFECTS, type LemusEffectType } from '../lemusEffects';

export const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/lemus');

export interface LemusModule {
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
  _lemus_levels?(out: number, capacity: number): number;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}
type Factory = (o: object) => Promise<LemusModule>;

export type Signal = (sample: number) => number;
export const sine = (hz: number, level: number): Signal => (i) => level * Math.sin((2 * Math.PI * hz * i) / RATE);
export const silence: Signal = () => 0;
/** Low, middle and high together, so that each control has something to move */
export const chord: Signal = (i) => sine(60, 0.1)(i) + sine(1000, 0.05)(i) + sine(6000, 0.05)(i);

/** `rig(type)` gives `make(values)`: one running unit with fixed noise. */
export function lemusEffectRig(type: LemusEffectType) {
  const { id, machine: params } = LEMUS_EFFECTS[type];
  const factory = new Function(`${readFileSync(resolve(dir, `${id}.js`), 'utf8')}\nreturn createLemus;`)() as Factory;
  const wasmBinary = readFileSync(resolve(dir, `${id}.wasm`));
  return async (values: Record<string, number> = {}) => {
    const m = await factory({ wasmBinary });
    expect(m._lemus_create(RATE, 0)).toBe(0);
    const input = m._malloc(BLOCK * 16), l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4);
    const set = (v: Record<string, number>) => Object.entries(v).forEach(([key, x]) => {
      const index = params.findIndex((p) => p.key === key);
      expect(index, key).toBeGreaterThanOrEqual(0);
      m._lemus_set_param(index, x);
    });
    set(values);
    let clock = 0;
    return {
      m, set,
      render(seconds: number, left: Signal, right: Signal = left, sideLeft: Signal = silence, sideRight: Signal = sideLeft): [Float32Array, Float32Array] {
        const n = Math.ceil((seconds * RATE) / BLOCK) * BLOCK;
        const out: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)];
        for (let at = 0; at < n; at += BLOCK, clock += BLOCK) {
          [left, right, sideLeft, sideRight].forEach((signal, ch) => {
            for (let i = 0; i < BLOCK; i++) m.HEAPF32[(input >> 2) + ch * BLOCK + i] = signal(clock + i);
          });
          m._lemus_process(input, l, r, BLOCK);
          out[0].set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), at);
          out[1].set(m.HEAPF32.subarray(r >> 2, (r >> 2) + BLOCK), at);
        }
        return out;
      },
    };
  };
}

/** The table in the wasm is the table of lemusEffects.ts. */
export function expectSameTable(m: LemusModule, type: LemusEffectType): void {
  const { machine: params } = LEMUS_EFFECTS[type];
  expect(m._lemus_get_num_params()).toBe(params.length);
  params.forEach((p, i) => {
    expect([m.UTF8ToString(m._lemus_param_name(i)), m._lemus_param_min(i), m._lemus_param_max(i), m._lemus_param_default(i), m._lemus_param_continuous(i)])
      .toEqual([p.label, p.min, p.max, p.def, p.step ? 0 : 1]);
  });
}

export const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
export const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);
/** Level of one frequency over the last half second, dB of full scale */
export function toneDb(x: Float32Array, hz: number): number {
  const n = RATE / 2, from = x.length - n;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * hz * i) / RATE; re += x[from + i] * Math.cos(a); im += x[from + i] * Math.sin(a); }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / n);
}
