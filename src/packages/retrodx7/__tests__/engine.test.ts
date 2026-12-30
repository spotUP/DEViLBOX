/** The shipped wasm of the firmware-free DX7 (public/retrodx7): sound without a ROM, tuning, every row of the table heard, voices, the worklet. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { PARAMS, at, dx7Values } from '../machine';
import { DX7_PRESETS } from '../presets';
import { readDx7Sysex } from '../sysex';

const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/retrodx7');

interface Module {
  _rdx7_create(rate: number): number;
  _rdx7_param_count(): number;
  _rdx7_param_key(i: number): number;
  _rdx7_param_min(i: number): number;
  _rdx7_param_max(i: number): number;
  _rdx7_set_param(i: number, v: number): void;
  _rdx7_set_all(p: number, n: number): void;
  _rdx7_note_on(note: number, velocity: number): void;
  _rdx7_note_off(note: number): void;
  _rdx7_all_notes_off(): void;
  _rdx7_process(p: number, n: number): void;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}
const factory = new Function(`${readFileSync(resolve(dir, 'RetroDX7.js'), 'utf8')}\nreturn createRetroDX7;`)() as (o: object) => Promise<Module>;
const wasmBinary = readFileSync(resolve(dir, 'RetroDX7.wasm'));

type Values = Readonly<Record<string, number>>;
const vector = (values: Values, from: number[] = dx7Values()): number[] => { const v = [...from]; for (const [key, x] of Object.entries(values)) v[at(key)] = x; return v; };

async function make(params: number[] = dx7Values(), rate = RATE) {
  const m = await factory({ wasmBinary });
  expect(m._rdx7_create(rate)).toBe(0);
  const out = m._malloc(BLOCK * 4), all = m._malloc(PARAMS.length * 4);
  const load = (values: number[]) => { m.HEAPF32.set(values, all >> 2); m._rdx7_set_all(all, values.length); };
  load(params);
  return {
    m, load,
    on: (note: number, velocity = 100) => m._rdx7_note_on(note, velocity),
    off: (note: number) => m._rdx7_note_off(note),
    set: (key: string, value: number) => m._rdx7_set_param(at(key), value),
    render(seconds: number): Float32Array {
      const x = new Float32Array(Math.ceil((seconds * rate) / BLOCK) * BLOCK);
      for (let i = 0; i < x.length; i += BLOCK) { m._rdx7_process(out, BLOCK); x.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + BLOCK), i); }
      return x;
    },
  };
}
const make1 = (values: Values) => make(vector(values));

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-20);
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Frequency from the autocorrelation peak eight periods on, refined between samples */
function frequency(x: Float32Array, expected: number, rate = RATE): number {
  const lagged = (lag: number) => { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; return s / (x.length - lag); };
  const middle = (8 * rate) / expected;
  let best = -Infinity, lag = 0;
  for (let l = Math.floor(middle * 0.97); l <= middle * 1.03; l++) { const v = lagged(l); if (v > best) { best = v; lag = l; } }
  const a = lagged(lag - 1), c = lagged(lag + 1);
  return (8 * rate) / (lag + (a - c) / (2 * (a - 2 * best + c)));
}
const cents = (x: Float32Array, hz: number, rate = RATE) => 1200 * Math.log2(frequency(x, hz, rate) / hz);
const hzOf = (note: number) => 440 * 2 ** ((note - 69) / 12);

describe('the firmware-free DX7 engine', () => {
  it('has the table the wasm has', async () => {
    const { m } = await make();
    const wasm = Array.from({ length: m._rdx7_param_count() }, (_, i) => [m.UTF8ToString(m._rdx7_param_key(i)), m._rdx7_param_min(i), m._rdx7_param_max(i)]);
    expect(wasm).toEqual(PARAMS.map((p) => [p.key, p.min, p.max]));
    for (const p of PARAMS) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
    // Every byte of a voice before its name is a row, once
    expect(PARAMS.flatMap((p) => p.at ?? []).sort((a, b) => a - b)).toEqual(Array.from({ length: 145 }, (_, i) => i));
    expect(new Set(PARAMS.map((p) => p.key)).size).toBe(PARAMS.length);
    expect(new Set(PARAMS.map((p) => p.name)).size).toBe(PARAMS.length);
  });

  it('sounds with no ROM of any kind, in tune, at both common rates', async () => {
    for (const rate of [44100, 48000]) {
      for (const note of [36, 48, 60, 72, 84]) {
        const s = await make(dx7Values(), rate);
        s.on(note);
        s.render(0.2);
        const x = s.render(0.5), off = cents(x, hzOf(note), rate);
        console.log(`[MEASURED] ${rate} Hz, note ${note}: ${rmsDb(x).toFixed(1)} dBFS RMS, ${off.toFixed(1)} cents`);
        expect(rmsDb(x), `note ${note}`).toBeGreaterThan(-40);
        expect(Math.abs(off), `note ${note}`).toBeLessThan(5);
      }
    }
  });

  it('is silent before a note, plays sixteen at once, and ends them at note-off and all-notes-off', async () => {
    const s = await make1({ op1_rate4: 80 });
    expect(peak(s.render(0.3))).toBeLessThan(1e-4);
    s.on(60);
    s.render(0.2);
    const one = rmsDb(s.render(0.3));
    s.off(60);
    s.render(0.6);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
    const chord = Array.from({ length: 16 }, (_, i) => 40 + 3 * i);
    chord.forEach((n) => s.on(n));
    s.render(0.3);
    const all = rmsDb(s.render(0.3));
    console.log(`[MEASURED] one note ${one.toFixed(1)} dBFS RMS, sixteen notes ${all.toFixed(1)}`);
    expect(all).toBeGreaterThan(one + 6);
    chord.forEach((n) => s.off(n));
    s.render(0.6);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
    chord.forEach((n) => s.on(n));
    s.render(0.1);
    s.m._rdx7_all_notes_off();
    s.render(0.6);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
  });

  it('plays the first note at once, with the voice it was given', async () => {
    // Operator 1 two octaves up: heard from the first block on
    const s = await make1({ op1_coarse: 4 });
    s.on(48);
    const x = s.render(0.3);
    const first = x.findIndex((v) => Math.abs(v) > 0.01);
    console.log(`[MEASURED] first sound ${((first / RATE) * 1000).toFixed(1)} ms after the key`);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first / RATE).toBeLessThan(0.02);
    expect(Math.abs(cents(s.render(0.5), hzOf(72)))).toBeLessThan(5);
  });

  it('keeps two instances apart', async () => {
    const alone = await make();
    alone.on(48);
    const want = alone.render(0.3);
    const a = await make(), b = await make1({ op1_coarse: 3, feedback: 7 });
    a.on(48); b.on(55);
    const got = new Float32Array(want.length);
    for (let i = 0; i < got.length; i += BLOCK) { got.set(a.render(BLOCK / RATE), i); b.render(BLOCK / RATE); }
    expect(same(got, want)).toBe(true);
  });

  it('hears every control, turned while notes play', async () => {
    // A voice in which every part of the unit is in use: algorithm 5 has three carriers, each with a modulator
    const rich: Values = {
      algorithm: 5, feedback: 4, lfo_speed: 80, lfo_delay: 20, lfo_pmd: 40, lfo_amd: 60, pms: 4, lfo_wave: 0, transpose: 0,
      peg_rate1: 60, peg_rate2: 50, peg_rate3: 50, peg_rate4: 60, peg_level1: 60, peg_level2: 45, peg_level3: 52, peg_level4: 50,
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap((o) => [
        [`op${o}_rate1`, 70], [`op${o}_rate2`, 50], [`op${o}_rate3`, 40], [`op${o}_rate4`, 50],
        [`op${o}_level1`, 99], [`op${o}_level2`, 85], [`op${o}_level3`, 75], [`op${o}_level4`, 10],
        [`op${o}_break`, 40], [`op${o}_left_depth`, 30], [`op${o}_right_depth`, 30], [`op${o}_left_curve`, 0], [`op${o}_right_curve`, 0],
        [`op${o}_rate_scaling`, 2], [`op${o}_ams`, 2], [`op${o}_velocity`, 3], [`op${o}_output`, o % 2 ? 90 : 75],
        [`op${o}_coarse`, 1 + (o % 3)], [`op${o}_fine`, 10], [`op${o}_detune`, 2],
      ])),
      bend_range: 5, porta_time: 30, wheel: 60, breath: 50, foot: 50, aftertouch: 50, bend: 0.3, volume: 127, expression: 100,
      wheel_pitch: 1, wheel_amp: 1, foot_amp: 1, breath_pitch: 1, aftertouch_bias: 1, aftertouch_pitch: 1, wheel_range: 60, foot_range: 60, breath_range: 60, aftertouch_range: 60,
    };
    // Some controls act only beside another setting
    const beside: Record<string, Values> = {
      // The step replaces the range; glissando and the portamento mode need a portamento
      bend_step: { bend_range: 0, bend: 1 }, porta_mode: { mono: 1 }, glissando: { porta_time: 60 },
      // Key sync is heard on the phase of the first cycles
      osc_sync: { lfo_pmd: 0, lfo_amd: 0 }, lfo_sync: { lfo_speed: 40 },
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((o) => [`op${o}_fine`, {}])),
    };
    const turnTo: Record<string, number> = { volume: 40, tune: 200, transpose: 12, algorithm: 32, sustain: 1, porta_pedal: 0 };
    const play = async (base: Values, key?: string, value = 0) => {
      const s = await make1(base);
      s.on(48, 90);
      const parts = [s.render(0.15)];
      if (key) s.set(key, value);
      parts.push(s.render(0.25));
      s.on(55, 60); s.on(72, 120);
      parts.push(s.render(0.4));
      s.off(48); s.off(55); s.off(72);
      parts.push(s.render(0.15));
      s.on(43, 100);
      parts.push(s.render(0.3));
      const x = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      parts.reduce((i, p) => { x.set(p, i); return i + p.length; }, 0);
      return x;
    };
    const plain = await play(rich);
    expect(same(plain, await play(rich)), 'the same voice renders the same').toBe(true);
    const deaf: string[] = [];
    for (const p of PARAMS) {
      const base = { ...rich, ...beside[p.key] };
      const now = base[p.key] ?? p.def;
      const other = turnTo[p.key] ?? (p.choices ? (now === p.max ? p.min : p.max) : now > (p.min + p.max) / 2 ? p.min : p.max);
      if (same(beside[p.key] ? await play(base) : plain, await play(base, p.key, other))) deaf.push(p.key);
    }
    console.log(`[MEASURED] ${PARAMS.length - deaf.length} of ${PARAMS.length} controls change the sound; the rest: ${deaf.join(', ')}`);
    expect(deaf).toEqual([]);
  }, 600_000);

  it('tunes by the master tune, the transpose, the coarse ratio and the bend range', async () => {
    const heard = async (values: Values, hz: number) => { const s = await make1(values); s.on(60); s.render(0.3); return cents(s.render(0.5), hz); };
    const base = hzOf(60);
    const up = await heard({ tune: 255 }, base * 2 ** (255 / 4096)), down = await heard({ tune: -256 }, base * 2 ** (-256 / 4096));
    const octave = await heard({ transpose: 12 }, base * 2), ratio = await heard({ op1_coarse: 2 }, base * 2);
    const bent = await heard({ bend: 1, bend_range: 12 }, base * 2), small = await heard({ bend: -1, bend_range: 2 }, base * 2 ** (-2 / 12));
    console.log(`[MEASURED] cents off: tune +255 ${up.toFixed(1)}, tune -256 ${down.toFixed(1)}, transpose +12 ${octave.toFixed(1)}, coarse 2 ${ratio.toFixed(1)}, bend up 12 ${bent.toFixed(1)}, bend down 2 ${small.toFixed(1)}`);
    for (const off of [up, down, octave, ratio]) expect(Math.abs(off)).toBeLessThan(5);
    // The bend wheel of the unit has its own steps (clean/Controllers.h)
    for (const off of [bent, small]) expect(Math.abs(off)).toBeLessThan(40);
  });

  it('mutes an operator with its switch, and a loaded voice switches all on again', async () => {
    const s = await make();
    s.set('op1_on', 0);
    s.render(0.1);
    s.on(60);
    expect(peak(s.render(0.3))).toBeLessThan(1e-3);
    s.off(60);
    s.load(vector({ op1_on: 1, op1_coarse: 2 }));
    s.render(0.3);
    s.on(60);
    expect(peak(s.render(0.3))).toBeGreaterThan(0.01);
  });

  it('has presets and library voices that sound and stay under full scale', async () => {
    const library = readDx7Sysex(new Uint8Array(readFileSync(resolve(dir, '../data/sysex/dx7/dexed-synprezfm-01.syx'))));
    expect(library.length).toBe(32);
    const voices = [...DX7_PRESETS.map((p) => ({ name: p.name, params: p.config.params })), ...library.slice(0, 8)];
    for (const { name, params } of voices) {
      const one = await make(dx7Values(params));
      one.on(60);
      const x = one.render(1.5);
      const top = async (keys: number) => {
        const chord = await make(dx7Values(params));
        Array.from({ length: keys }, (_, i) => 36 + (keys === 8 ? 6 : 3) * i).forEach((n) => chord.on(n, 127));
        return 20 * Math.log10(peak(chord.render(1.5)));
      };
      const eight = await top(8), sixteen = await top(16);
      console.log(`[MEASURED] ${name}: one note peak ${(20 * Math.log10(peak(x))).toFixed(1)} dBFS, ${rmsDb(x).toFixed(1)} RMS; eight notes at full velocity: peak ${eight.toFixed(1)}; sixteen: ${sixteen.toFixed(1)}`);
      // A voice that fades in slowly gets the time
      expect(peak(x) > 0.01 ? peak(x) : peak(one.render(8)), name).toBeGreaterThan(0.01);
      // Sixteen keys at full velocity can pass full scale on a few voices (the sum is not clipped); eight never do
      expect(eight, name).toBeLessThan(0);
    }
  }, 240_000);

  it('renders far faster than real time', async () => {
    const s = await make();
    Array.from({ length: 16 }, (_, i) => 40 + 3 * i).forEach((n) => s.on(n));
    s.render(0.5);
    const start = performance.now();
    s.render(4);
    const load = (performance.now() - start) / 4000;
    console.log(`[MEASURED] sixteen voices take ${(load * 100).toFixed(1)} % of one core`);
    expect(load).toBeLessThan(1);
  });
});

describe('the firmware-free DX7 worklet', () => {
  it('plays a timed note on both channels, takes a live control and stops', async () => {
    const { proc, send } = await startWorklet('retrodx7', 'RetroDX7');
    const run = (blocks: number) => {
      let top = 0;
      for (let b = 0; b < blocks; b++) {
        const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
        proc.process([[]], [out]);
        expect(same(out[0], out[1])).toBe(true);
        top = Math.max(top, peak(out[0]));
      }
      return top;
    };
    await send({ type: 'setParams', values: dx7Values() });
    run(20);
    // The harness clock stands at 0: a note 1 ms ahead starts inside a block
    await send({ type: 'noteOn', note: 48, velocity: 100, time: 0.001 });
    const open = run(150);
    expect(open).toBeGreaterThan(0.01);
    await send({ type: 'setParam', index: at('volume'), value: 0 });
    run(40);
    expect(run(100)).toBeLessThan(open / 2);
    await send({ type: 'allNotesOff' });
    run(400);
    expect(run(50)).toBeLessThan(1e-3);
  });
});
