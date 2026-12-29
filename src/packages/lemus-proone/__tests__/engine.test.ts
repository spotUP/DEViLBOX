import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startWorklet } from '@/engine/__tests__/workletHarness';
import { lemusPresetValues } from '../../lemus-shared/machine';
import { PRO_ONE as machine } from '../machine';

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
  _lemus_save_state(p: number, capacity: number): number;
  _lemus_load_state(p: number, size: number): number;
  _malloc(n: number): number;
  UTF8ToString(p: number): string;
  HEAPF32: Float32Array;
  HEAPU8: Uint8Array;
}

const factory = new Function(`${readFileSync(resolve(dir, 'proone.js'), 'utf8')}\nreturn createLemus;`)() as (o: object) => Promise<LemusModule>;
const wasmBinary = readFileSync(resolve(dir, 'proone.wasm'));

type Values = Readonly<Record<string, number>>;

/** One machine with fixed random streams */
async function make(values: Values = {}) {
  const m = await factory({ wasmBinary });
  expect(m._lemus_create(RATE, 0)).toBe(0);
  const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4), state = m._malloc(4096), input = m._malloc(BLOCK * 4);
  const set = (v: Values) => Object.entries(v).forEach(([k, x]) => m._lemus_set_param(index(k), x));
  set(values);
  return {
    m, set,
    on: (note: number) => m._lemus_note_on(note, 100),
    off: (note: number) => m._lemus_note_off(note),
    render(seconds: number, plugged = false): Float32Array {
      const out = new Float32Array(Math.ceil((seconds * RATE) / BLOCK) * BLOCK);
      for (let at = 0; at < out.length; at += BLOCK) {
        if (plugged) for (let i = 0; i < BLOCK; i++) m.HEAPF32[(input >> 2) + i] = 0.2 * Math.sin((at + i) * 0.05);
        m._lemus_process(plugged ? input : 0, l, r, BLOCK);
        out.set(m.HEAPF32.subarray(l >> 2, (l >> 2) + BLOCK), at);
      }
      return out;
    },
    save: () => Array.from(m.HEAPU8.subarray(state, state + m._lemus_save_state(state, 4096))),
    load(bytes: number[]) { m.HEAPU8.set(bytes, state); return m._lemus_load_state(state, bytes.length); },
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

describe('lemus Pro-One', () => {
  it('has the table the wasm has', async () => {
    const { m } = await make();
    const wasm = Array.from({ length: m._lemus_get_num_params() }, (_, i) =>
      [m.UTF8ToString(m._lemus_param_name(i)), m._lemus_param_min(i), m._lemus_param_max(i), m._lemus_param_default(i), m._lemus_param_continuous(i)]);
    expect(wasm).toEqual(machine.params.map((p) => [p.name, p.min, p.max, p.def, 'continuous' in p ? 1 : 0]));
    for (const p of machine.params) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
  });

  it('plays six octaves in tune, and folds notes beyond the octave switches in by octaves', async () => {
    for (const [note, sounding] of [[24, 24], [36, 36], [48, 48], [60, 60], [72, 72], [84, 84], [96, 96], [12, 24], [108, 96]]) {
      const s = await make();
      s.on(note);
      s.render(0.3);
      const hz = 440 * 2 ** ((sounding - 69) / 12);
      const cents = 1200 * Math.log2(frequency(s.render(0.5), hz) / hz);
      console.log(`[MEASURED] note ${note}: ${cents.toFixed(1)} cents from ${hz.toFixed(2)} Hz`);
      expect(Math.abs(cents), `note ${note}`).toBeLessThan(10);
    }
  });

  it('goes back to the octave of the note still held', async () => {
    const s = await make();
    const cents = (note: number) => { const hz = 440 * 2 ** ((note - 69) / 12); return Math.abs(1200 * Math.log2(frequency(s.render(0.5), hz) / hz)); };
    s.on(72); s.render(0.3);
    s.on(84); s.render(0.3); // the same key as 72
    expect(cents(84)).toBeLessThan(10);
    s.off(84); s.render(0.3);
    expect(cents(72)).toBeLessThan(10);
    s.on(79); s.on(55); s.render(0.3); // another key: the firmware plays the lowest
    expect(cents(55)).toBeLessThan(10);
  });

  it('ends a note at its note-off, and every note at all-notes-off', async () => {
    const s = await make();
    s.on(48);
    expect(peak(s.render(0.5))).toBeGreaterThan(0.05);
    expect(s.m._lemus_lamps()).toBe(1);
    s.off(48);
    s.render(3);
    expect(s.m._lemus_lamps()).toBe(0);
    expect(peak(s.render(0.5))).toBeLessThan(1e-4);
    s.on(48); s.on(36); s.on(60); // 36 and 48 are two keys
    s.render(0.2);
    s.m._lemus_all_notes_off();
    s.render(3);
    expect(peak(s.render(0.5))).toBeLessThan(1e-4);
  });

  it('strikes again when a tracker lets a note go and plays the next at the same instant', async () => {
    for (const next of [48, 50]) {
      const s = await make({ amp_a: 0, amp_d: 3, amp_s: 0 });
      s.on(48);
      const first = peak(s.render(0.1));
      s.render(0.9);
      const before = peak(s.render(0.1));
      s.off(48);
      s.on(next);
      const again = peak(s.render(0.1));
      expect(before).toBeLessThan(first / 10);
      expect(again).toBeGreaterThan(first * 0.7);
    }
  });

  it('keeps two instances apart', async () => {
    const alone = await make();
    alone.on(48);
    const want = alone.render(0.3);
    const a = await make(), b = await make({ cutoff: 1, osca_pulse: 1 });
    a.on(48);
    b.on(55);
    const got = new Float32Array(want.length);
    for (let at = 0; at < got.length; at += BLOCK) { got.set(a.render(BLOCK / RATE), at); b.render(BLOCK / RATE); }
    expect(same(got, want)).toBe(true);
  });

  it('hears every parameter', async () => {
    const rich: Values = {
      osca_pulse: 1, osca_pw: 4, oscb_saw: 1, oscb_pulse: 1, oscb_freq: 2, mix_b: 6, mix_noise: 2, resonance: 5, cutoff: 5, glide: 4,
      mod_fenv: 3, route_fenv: 0, mod_oscb: 3, mod_lfo: 4, mod_wheel: 0.5, lfo_square: 1, lfo_freq: 7,
      dest_osca_freq: 0, dest_osca_pw: 0, dest_oscb_freq: 2, dest_oscb_pw: 2, dest_filter: 2, amp_a: 1, filt_a: 1, amp_d: 2, amp_s: 6,
    };
    const play = async (values: Values) => {
      const s = await make(values);
      s.on(48);
      const parts = [s.render(0.25)];
      s.on(55);
      parts.push(s.render(0.25));
      s.off(48); s.off(55);
      parts.push(s.render(0.15));
      s.on(41);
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
      const base: Values = p.key === 'record' ? { ...rich, seq: 0 } : rich;
      const now = base[p.key] ?? p.def;
      const other = 'continuous' in p ? (now + (now > (p.min + p.max) / 2 ? -1 : 1) * 0.3 * (p.max - p.min)) : now === p.max ? p.min : p.max;
      if (same(base === rich ? plain : await play(base), await play({ ...base, [p.key]: other }))) deaf.push(p.key);
    }
    expect(deaf).toEqual([]);
  });

  it('hears the AUDIO IN jack', async () => {
    const dry = await make({ mix_noise: 6 }), wet = await make({ mix_noise: 6 });
    dry.on(48); wet.on(48);
    expect(same(dry.render(0.2), wet.render(0.2, true))).toBe(false);
  });

  it('keeps a recorded sequence, and plays it in another instance', async () => {
    const s = await make({ seq: 0, record: 1 });
    const before = s.save();
    for (const n of [48, 51, 55]) { s.on(n); s.render(0.1); s.off(n); s.render(0.1); }
    s.set({ record: 0 });
    s.render(0.1);
    const state = s.save();
    expect(state).not.toEqual(before);
    const t = await make();
    expect(t.load(state)).toBe(0);
    expect(t.save()).toEqual(state);
    expect(t.load([9, 9])).toBe(-1);
  });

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
  });
});

describe('the shared lemus worklet', () => {
  it('plays a note, reports the GATE lamp and a recorded sequence, and takes the sequence back', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'proone');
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
    await send({ type: 'setParams', values: machine.params.map((p) => ({ seq: 0, record: 1 } as Values)[p.key] ?? p.def) });
    run(10);
    await send({ type: 'noteOn', note: 48, velocity: 100 });
    expect(run(100)).toBeGreaterThan(0.05);
    await send({ type: 'noteOff', note: 48 });
    run(100);
    const messages = posted as Array<{ type?: string; lamps?: number; state?: number[] }>;
    expect(messages.filter((m) => m.type === 'lamps').map((m) => m.lamps).slice(0, 2)).toEqual([1, 0]);
    const state = messages.filter((m) => m.type === 'state').at(-1)?.state;
    expect(state?.length).toBeGreaterThan(4);

    const other = await startWorklet('lemus', 'Lemus', undefined, 'proone');
    await other.send({ type: 'loadState', state });
    expect((other.proc as unknown as { readState(): number[] }).readState()).toEqual(state);
  });
});
