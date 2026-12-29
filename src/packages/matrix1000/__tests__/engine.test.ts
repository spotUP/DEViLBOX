/** The shipped wasm of the Matrix-1000 (public/matrix1000): sound without a ROM, tuning, every row of the table heard, presets, tempo, the worklet. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { PARAMS, at, matrixValues } from '../machine';
import { MATRIX_PRESETS } from '../presets';

const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/matrix1000');

interface Module {
  _m1000_create(rate: number): number;
  _m1000_param_count(): number;
  _m1000_param_key(i: number): number;
  _m1000_param_min(i: number): number;
  _m1000_param_max(i: number): number;
  _m1000_set_param(i: number, v: number): void;
  _m1000_set_all(p: number, n: number): void;
  _m1000_note_on(note: number, velocity: number): void;
  _m1000_note_off(note: number): void;
  _m1000_all_notes_off(): void;
  _m1000_tempo(bpm: number): void;
  _m1000_voices(): number;
  _m1000_process(p: number, n: number): void;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}
const factory = new Function(`${readFileSync(resolve(dir, 'Matrix1000.js'), 'utf8')}\nreturn createMatrix1000;`)() as (o: object) => Promise<Module>;
const wasmBinary = readFileSync(resolve(dir, 'Matrix1000.wasm'));

type Values = Readonly<Record<string, number>>;
const vector = (values: Values): number[] => { const v = matrixValues(); for (const [key, x] of Object.entries(values)) v[at(key)] = x; return v; };

async function make(params: number[] = matrixValues()) {
  const m = await factory({ wasmBinary });
  expect(m._m1000_create(RATE)).toBe(0);
  const out = m._malloc(BLOCK * 4), all = m._malloc(PARAMS.length * 4);
  m.HEAPF32.set(params, all >> 2);
  m._m1000_set_all(all, params.length);
  return {
    m,
    on: (note: number, velocity = 100) => m._m1000_note_on(note, velocity),
    off: (note: number) => m._m1000_note_off(note),
    set: (key: string, value: number) => m._m1000_set_param(at(key), value),
    render(seconds: number): Float32Array {
      const x = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
      for (let i = 0; i < x.length; i += BLOCK) { m._m1000_process(out, BLOCK); x.set(m.HEAPF32.subarray(out >> 2, (out >> 2) + BLOCK), i); }
      return x;
    },
  };
}
const make1 = (values: Values) => make(vector(values));

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-20);
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Frequency from the autocorrelation peak eight periods on, refined between samples */
function frequency(x: Float32Array, expected: number): number {
  const lagged = (lag: number) => { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; return s / (x.length - lag); };
  const middle = (8 * RATE) / expected;
  let best = -Infinity, lag = 0;
  for (let l = Math.floor(middle * 0.97); l <= middle * 1.03; l++) { const v = lagged(l); if (v > best) { best = v; lag = l; } }
  const a = lagged(lag - 1), c = lagged(lag + 1);
  return (8 * RATE) / (lag + (a - c) / (2 * (a - 2 * best + c)));
}

describe('the Matrix-1000 engine', () => {
  it('has the table the wasm has', async () => {
    const { m } = await make();
    const wasm = Array.from({ length: m._m1000_param_count() }, (_, i) => [m.UTF8ToString(m._m1000_param_key(i)), m._m1000_param_min(i), m._m1000_param_max(i)]);
    expect(wasm).toEqual(PARAMS.map((p) => [p.key, p.min, p.max]));
    for (const p of PARAMS) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
    // Every byte of a patch after its name is a row, once
    expect(PARAMS.flatMap((p) => p.at ?? []).sort((a, b) => a - b)).toEqual(Array.from({ length: 126 }, (_, i) => i + 8));
  });

  it('sounds with no ROM of any kind, in tune', async () => {
    for (const note of [36, 48, 60, 72, 84]) {
      const s = await make();
      s.render(0.1);
      s.on(note);
      s.render(0.2);
      const x = s.render(0.5), hz = 440 * 2 ** ((note - 69) / 12);
      const cents = 1200 * Math.log2(frequency(x, hz) / hz);
      console.log(`[MEASURED] note ${note}: ${rmsDb(x).toFixed(1)} dBFS RMS, ${cents.toFixed(1)} cents`);
      expect(rmsDb(x), `note ${note}`).toBeGreaterThan(-40);
      expect(Math.abs(cents), `note ${note}`).toBeLessThan(10);
    }
  });

  it('is silent before a note, plays six at once, and ends them at note-off and all-notes-off', async () => {
    const s = await make();
    expect(peak(s.render(0.3))).toBeLessThan(1e-3);
    expect(s.m._m1000_voices()).toBe(0);
    const chord = [48, 52, 55, 60, 64, 67];
    chord.forEach((n) => s.on(n));
    s.render(0.2);
    expect(s.m._m1000_voices()).toBe(63);
    chord.forEach((n) => s.off(n));
    s.render(0.5);
    expect(s.m._m1000_voices()).toBe(0);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
    chord.forEach((n) => s.on(n));
    s.render(0.1);
    s.m._m1000_all_notes_off();
    s.render(0.5);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
  });

  it('strikes again when a tracker lets a note go and plays the next at the same instant', async () => {
    for (const next of [48, 50]) {
      const s = await make1({ env2_decay: 24, env2_sustain: 0 });
      s.on(48);
      const first = peak(s.render(0.1));
      s.render(1.5);
      expect(peak(s.render(0.1))).toBeLessThan(first / 10);
      s.off(48);
      s.on(next);
      expect(peak(s.render(0.1))).toBeGreaterThan(first * 0.7);
    }
  });

  it('keeps two instances apart', async () => {
    const alone = await make();
    alone.on(48);
    const want = alone.render(0.3);
    const a = await make(), b = await make1({ cutoff: 40, osc1_wave: 1 });
    a.on(48); b.on(55);
    const got = new Float32Array(want.length);
    for (let i = 0; i < got.length; i += BLOCK) { got.set(a.render(BLOCK / RATE), i); b.render(BLOCK / RATE); }
    expect(same(got, want)).toBe(true);
  });

  it('hears every control, turned while notes play', async () => {
    // A patch in which every part of the unit is in use
    const rich: Values = {
      osc1_wave: 3, osc1_shape: 10, osc1_width: 20, osc1_freq_lfo1: 30, osc1_width_lfo2: 30, osc1_levers: 3, osc1_porta: 1,
      osc2_wave: 3, osc2_shape: 20, osc2_width: 24, osc2_freq: 7, osc2_freq_lfo1: 20, osc2_width_lfo2: 20, osc2_levers: 3, osc2_keys: 3, osc2_detune: 5,
      sync: 1, mix: 31, cutoff: 50, resonance: 30, filter_env1: 40, filter_pressure: 30, filter_levers: 3, filter_keys: 1, fm: 20, fm_env3: 40, fm_pressure: 40,
      vca1: 40, vca1_velocity: 20, vca2_env2: 60,
      ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`env${n}_delay`, 3], [`env${n}_attack`, 14], [`env${n}_decay`, 24], [`env${n}_sustain`, 36], [`env${n}_release`, 24], [`env${n}_amount`, 50], [`env${n}_velocity`, 20]])),
      env3_trigger: 2,
      lfo1_speed: 57, lfo1_amount: 40, lfo1_ramp: 40, lfo1_speed_mod: 20, lfo1_trigger: 1, lfo1_retrigger: 5,
      lfo2_speed: 55, lfo2_amount: 40, lfo2_ramp: 40, lfo2_speed_mod: 20, lfo2_trigger: 1, lfo2_retrigger: 5,
      ramp1_rate: 30, ramp2_rate: 34, porta_rate: 30, porta_velocity: 20, track_input: 9, track_1: 10, track_2: 40, track_3: 20, track_4: 50, track_5: 30,
      mod1_source: 11, mod1_amount: 40, mod1_dest: 9, mod2_source: 7, mod2_amount: 40, mod2_dest: 3,
      ...Object.fromEntries([3, 4, 5, 6, 7, 8, 9, 10].flatMap((n) => [[`mod${n}_source`, 4 + (n % 2)], [`mod${n}_amount`, 36 + n], [`mod${n}_dest`, n - 2]])),
      vib_speed: 45, vib_amount: 30, vib_speed_source: 1, vib_speed_mod: 20, vib_amount_source: 1, vib_amount_mod: 40,
      spread: 1, lever2: 60, lever3: 20, pedal1: 30, pedal2: 0, pressure: 40, bend: 0.2, volume: 100,
    };
    // Some controls act only beside another setting
    const beside: Record<string, Values> = {
      lfo1_sample: { lfo1_wave: 6 }, lfo2_sample: { lfo2_wave: 6 }, lever3: { mod10_source: 20 }, pedal1: { mod10_source: 16 }, pedal2: { mod10_source: 17 },
      // Lag bends the steps of a wave that jumps
      lfo1_lag: { lfo1_wave: 3 }, lfo2_lag: { lfo2_wave: 3 },
      // The keys played reach the lower half of the curve only
      track_4: { track_input: 12 }, track_5: { track_input: 12 },
      ...Object.fromEntries([1, 2, 3].map((n) => [`env${n}_mode`, { [`env${n}_decay`]: 4 }])),
    };
    // Where the far end of the range happens to do what the patch does already
    const turnTo: Record<string, number> = { filter_keys: 2, key_mode: 2, lfo1_sync: 1, env1_trigger: 4, env2_trigger: 4, env3_trigger: 4, env1_mode: 1, env2_mode: 1, env3_mode: 1 };
    const play = async (base: Values, key?: string, value = 0) => {
      const s = await make1(base);
      s.on(48, 90);
      const parts = [s.render(0.15)];
      if (key) s.set(key, value);
      parts.push(s.render(0.15));
      s.on(55, 60); s.on(60, 120);
      parts.push(s.render(0.4));
      s.off(48); s.off(55); s.off(60);
      parts.push(s.render(0.1));
      s.on(43, 100);
      parts.push(s.render(0.2));
      const x = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      parts.reduce((i, p) => { x.set(p, i); return i + p.length; }, 0);
      return x;
    };
    const plain = await play(rich);
    expect(same(plain, await play(rich)), 'the same patch renders the same').toBe(true);
    const deaf: string[] = [];
    for (const p of PARAMS) {
      const base = { ...rich, ...beside[p.key] };
      const now = base[p.key] ?? p.def;
      const other = turnTo[p.key] ?? (p.choices ? (now === p.max ? p.min : p.max) : now > (p.min + p.max) / 2 ? p.min : p.max);
      if (same(beside[p.key] ? await play(base) : plain, await play(base, p.key, other))) deaf.push(p.key);
    }
    console.log(`[MEASURED] ${PARAMS.length - deaf.length} of ${PARAMS.length} controls change the sound; the rest: ${deaf.join(', ')}`);
    expect(deaf).toEqual([]);
  }, 240_000);

  it('follows the tempo of the song when an LFO is synced', async () => {
    const steps = async (bpm: number) => {
      // LFO 1 as a square of one quarter note opens the amplifier
      const s = await make1({ lfo1_sync: 8, lfo1_wave: 3, lfo1_amount: 63, vca2_env2: 0, mod1_source: 4, mod1_amount: 63, mod1_dest: 12 });
      s.m._m1000_tempo(bpm);
      s.on(48);
      s.render(0.5);
      const level: boolean[] = [];
      for (let i = 0; i < 800; i++) level.push(peak(s.render(0.01)) > 0.02);
      return level.filter((v, i) => i > 0 && v && !level[i - 1]).length;
    };
    const slow = await steps(80), fast = await steps(160);
    console.log(`[MEASURED] quarter notes in 8 s: ${slow} at 80 BPM (10.7), ${fast} at 160 BPM (21.3)`);
    expect(slow).toBeGreaterThanOrEqual(10); expect(slow).toBeLessThanOrEqual(12);
    expect(fast).toBeGreaterThanOrEqual(20); expect(fast).toBeLessThanOrEqual(23);
  });

  it('has presets that sound and stay under full scale', async () => {
    for (const { name, config } of MATRIX_PRESETS) {
      const one = await make(matrixValues(config.params));
      one.on(48);
      const x = one.render(2);
      const chord = await make(matrixValues(config.params));
      [48, 52, 55, 60, 64, 67].forEach((n) => chord.on(n, 127));
      const all = chord.render(2);
      console.log(`[MEASURED] ${name}: ${rmsDb(x).toFixed(1)} dBFS RMS, peak ${(20 * Math.log10(peak(x))).toFixed(1)}; six notes: peak ${(20 * Math.log10(peak(all))).toFixed(1)} dBFS`);
      expect(rmsDb(x), name).toBeGreaterThan(-42);
      expect(peak(all), name).toBeLessThan(1);
    }
  }, 120_000);

  it('renders far faster than real time', async () => {
    const s = await make();
    [48, 52, 55, 60, 64, 67].forEach((n) => s.on(n));
    s.render(0.5);
    const start = performance.now();
    s.render(4);
    const load = (performance.now() - start) / 4000;
    console.log(`[MEASURED] six voices take ${(load * 100).toFixed(1)} % of one core`);
    expect(load).toBeLessThan(1);
  });
});

describe('the Matrix-1000 worklet', () => {
  it('plays a timed note on both channels, reports its voice, takes a live control and stops', async () => {
    const { proc, send, posted } = await startWorklet('matrix1000', 'Matrix1000');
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
    await send({ type: 'setParams', values: matrixValues() });
    run(20);
    // The harness clock stands at 0: a note 1 ms ahead starts inside a block
    await send({ type: 'noteOn', note: 48, velocity: 100, time: 0.001 });
    const open = run(150);
    expect(open).toBeGreaterThan(0.02);
    await send({ type: 'setParam', index: at('cutoff'), value: 0 });
    run(20);
    expect(run(100)).toBeLessThan(open / 2);
    await send({ type: 'allNotesOff' });
    run(200);
    const voices = (posted as Array<{ type?: string; voices?: number }>).filter((m) => m.type === 'voices').map((m) => m.voices);
    expect(voices[0]).not.toBe(0);
    expect(voices.at(-1)).toBe(0);
  });
});
