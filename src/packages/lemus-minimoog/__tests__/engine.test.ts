import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { lemusPresetValues } from '../../lemus-shared/machine';
import { MINIMOOG as machine } from '../machine';

const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/lemus');
const index = (key: string) => {
  const i = machine.params.findIndex((p) => p.key === key);
  if (i < 0) throw new Error(`no parameter ${key}`);
  return i;
};

interface LemusModule {
  _lemus_create(rate: number, seed: number): number;
  _lemus_get_num_params(): number;
  _lemus_param_name(i: number): number;
  _lemus_param_min(i: number): number;
  _lemus_param_max(i: number): number;
  _lemus_param_default(i: number): number;
  _lemus_param_continuous(i: number): number;
  _lemus_set_param(i: number, v: number): void;
  _lemus_note_on(note: number, velocity: number): void;
  _lemus_note_off(note: number): void;
  _lemus_all_notes_off(): void;
  _lemus_process(input: number, l: number, r: number, n: number): void;
  _lemus_lamps(): number;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
}

const factory = new Function(`${readFileSync(resolve(dir, 'minimoog.js'), 'utf8')}\nreturn createLemus;`)() as (o: object) => Promise<LemusModule>;
const wasmBinary = readFileSync(resolve(dir, 'minimoog.wasm'));

type Values = Readonly<Record<string, number>>;

/** One machine with fixed random streams */
async function make(values: Values = {}) {
  const m = await factory({ wasmBinary });
  expect(m._lemus_create(RATE, 0)).toBe(0);
  const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4);
  const set = (v: Values) => Object.entries(v).forEach(([k, x]) => m._lemus_set_param(index(k), x));
  set(values);
  return {
    m, set,
    on: (note: number) => m._lemus_note_on(note, 100),
    off: (note: number) => m._lemus_note_off(note),
    render(seconds: number): Float32Array {
      const out = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
      for (let at = 0; at < out.length; at += BLOCK) {
        m._lemus_process(0, l, r, BLOCK);
        out.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), at);
      }
      return out;
    },
  };
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length);
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Frequency from the autocorrelation peak near the expected period, refined between samples */
function frequency(x: Float32Array, expected: number): number {
  const at = (lag: number) => { let s = 0; for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag]; return s / (x.length - lag); };
  const periods = 8, middle = (periods * RATE) / expected;
  let best = 0, bestAt = 0;
  for (let lag = Math.floor(middle * 0.97); lag <= middle * 1.03; lag++) { const v = at(lag); if (v > best) { best = v; bestAt = lag; } }
  const a = at(bestAt - 1), c = at(bestAt + 1);
  return (periods * RATE) / (bestAt + (a - c) / (2 * (a - 2 * best + c)));
}

describe('lemus Minimoog', () => {
  it('has the table the wasm has', async () => {
    const { m } = await make();
    const wasm = Array.from({ length: m._lemus_get_num_params() }, (_, i) =>
      [m.UTF8ToString(m._lemus_param_name(i)), m._lemus_param_min(i), m._lemus_param_max(i), m._lemus_param_default(i), m._lemus_param_continuous(i)]);
    expect(wasm).toEqual(machine.params.map((p) => [p.name, p.min, p.max, p.def, 'continuous' in p ? 1 : 0]));
    for (const p of machine.params) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
  });

  it('plays its keyboard in tune, and notes beyond its ends', async () => {
    for (const note of [36, 41, 48, 60, 72, 84, 96]) {
      const s = await make({ cutoff: 5 });
      s.on(note);
      s.render(0.3);
      const hz = 440 * 2 ** ((note - 69) / 12);
      const cents = 1200 * Math.log2(frequency(s.render(0.4), hz) / hz);
      console.log(`[MEASURED] note ${note}: ${cents.toFixed(1)} cents from ${hz.toFixed(2)} Hz`);
      expect(Math.abs(cents), `note ${note}`).toBeLessThan(15);
    }
  }, 60000);

  it('plays the lowest key held', async () => {
    const s = await make({ cutoff: 5 });
    const cents = (note: number) => { const hz = 440 * 2 ** ((note - 69) / 12); return Math.abs(1200 * Math.log2(frequency(s.render(0.4), hz) / hz)); };
    s.on(60); s.on(67); s.render(0.2);
    expect(cents(60)).toBeLessThan(15);
    s.off(60); s.render(0.2);
    expect(cents(67)).toBeLessThan(15);
  }, 60000);

  it('ends a note at its note-off, falls asleep, and wakes at the next note', async () => {
    const s = await make();
    s.on(48);
    const loud = peak(s.render(0.3));
    expect(loud).toBeGreaterThan(0.05);
    s.off(48);
    s.render(1);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
    const start = performance.now();
    s.render(1);
    expect(performance.now() - start, 'a second asleep').toBeLessThan(100);
    s.on(48);
    expect(peak(s.render(0.3))).toBeGreaterThan(loud * 0.8);
    s.on(36); s.on(60);
    s.m._lemus_all_notes_off();
    s.render(1);
    expect(peak(s.render(0.2))).toBeLessThan(1e-3);
  }, 60000);

  it('strikes again when a tracker lets a note go and plays the next at the same instant', async () => {
    for (const [next, decay] of [[48, 0], [50, 0], [50, 1]]) {
      const s = await make({ l_attack: 0, l_decay: 3, l_sustain: 0, decay });
      s.on(48);
      const first = peak(s.render(0.1));
      s.render(1.4);
      const before = peak(s.render(0.1));
      s.off(48);
      s.on(next);
      const again = peak(s.render(0.1));
      expect(before).toBeLessThan(first / 10);
      expect(again, `note ${next}, decay ${decay}`).toBeGreaterThan(first * 0.7);
    }
  }, 60000);

  it('is silent when switched off, takes no note then, and comes back', async () => {
    const s = await make({ power: 0 });
    s.on(48);
    expect(peak(s.render(0.1))).toBe(0);
    s.off(48);
    s.set({ power: 1 });
    s.render(2.5);
    s.on(48);
    expect(peak(s.render(0.2))).toBeGreaterThan(0.05);
    s.set({ power: 0 });
    s.render(0.01);
    expect(peak(s.render(0.1))).toBe(0);
  }, 60000);

  it('lights OVERLOAD with a hot signal in the feedback cable only', async () => {
    const s = await make();
    s.on(48);
    s.render(0.3);
    expect(s.m._lemus_lamps()).toBe(0);
    s.set({ phones_to_ext: 1, on_ext: 1, vol_ext: 10, phones: 10 });
    s.render(0.3);
    expect(s.m._lemus_lamps()).toBe(1);
  }, 60000);

  it('keeps two instances apart', async () => {
    const alone = await make();
    alone.on(48);
    const want = alone.render(0.2);
    const a = await make(), b = await make({ cutoff: -4, on2: 1, vol2: 8 });
    a.on(48);
    b.on(55);
    const got = new Float32Array(want.length);
    for (let at = 0; at < got.length; at += BLOCK) { got.set(a.render(BLOCK / RATE), at); b.render(BLOCK / RATE); }
    expect(same(got, want)).toBe(true);
  }, 60000);

  it('hears every parameter', async () => {
    const rich: Values = {
      on2: 1, vol2: 7, on3: 1, vol3: 5, on_noise: 1, vol_noise: 4, wave2: 3, wave3: 1, freq2: 1, freq3: -2, emphasis: 5, amount: 5, cutoff: -1,
      glide_on: 1, glide: 4, osc_mod: 1, filter_mod: 1, mod_mix: 4, mod_wheel: 0.6, phones_to_ext: 1, on_ext: 1, vol_ext: 5,
      f_attack: 2, l_attack: 2, f_decay: 2, l_decay: 2, l_sustain: 6,
    };
    const play = async (values: Values) => {
      const s = await make(values);
      s.on(48);
      const parts = [s.render(0.2)];
      s.on(43);
      parts.push(s.render(0.15));
      s.off(48); s.off(43);
      parts.push(s.render(0.1));
      s.on(55);
      parts.push(s.render(0.1));
      const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    };
    const plain = await play(rich);
    expect(same(plain, await play(rich)), 'the same patch renders the same').toBe(true);
    const deaf: string[] = [];
    for (const p of machine.params) {
      const now = rich[p.key] ?? p.def;
      const other = 'continuous' in p ? (now + (now > (p.min + p.max) / 2 ? -1 : 1) * 0.3 * (p.max - p.min)) : now === p.max ? p.min : p.max;
      if (same(plain, await play({ ...rich, [p.key]: other }))) deaf.push(p.key);
    }
    expect(deaf).toEqual([]);
  }, 240000);

  it('has presets that name real parameters, sound, and stay under full scale', async () => {
    for (const preset of machine.presets) {
      const values = lemusPresetValues(machine, preset);
      for (const key of Object.keys(preset.values)) index(key);
      const s = await make();
      values.forEach((v, i) => s.m._lemus_set_param(i, v));
      s.on(48);
      const out = s.render(2);
      console.log(`[MEASURED] ${preset.name}: ${rmsDb(out).toFixed(1)} dBFS RMS, peak ${(20 * Math.log10(peak(out))).toFixed(1)} dBFS`);
      expect(rmsDb(out), preset.name).toBeGreaterThan(-40);
      expect(peak(out), preset.name).toBeLessThan(1);
    }
  }, 240000);
});

describe('the shared lemus worklet', () => {
  it('plays the Minimoog and reports its lamp', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'minimoog');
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
    await send({ type: 'setParams', values: machine.params.map((p) => ({ phones_to_ext: 1, on_ext: 1, vol_ext: 10, phones: 10 } as Values)[p.key] ?? p.def) });
    run(10);
    await send({ type: 'noteOn', note: 48, velocity: 100 });
    expect(run(100)).toBeGreaterThan(0.05);
    expect((posted as Array<{ type?: string; lamps?: number }>).filter((m) => m.type === 'lamps').at(-1)?.lamps).toBe(1);
  }, 60000);
});
