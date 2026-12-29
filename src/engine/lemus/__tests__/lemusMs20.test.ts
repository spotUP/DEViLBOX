import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LEMUS_MACHINES, lemusPresetValues } from '../lemusMachines';
import { startWorklet } from '../../__tests__/workletHarness';

const RATE = 48000, BLOCK = 128;
const dir = resolve(__dirname, '../../../../public/lemus');
const machine = LEMUS_MACHINES.LemusMs20;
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

const factory = new Function(`${readFileSync(resolve(dir, 'ms20.js'), 'utf8')}\nreturn createLemus;`)() as (o: object) => Promise<LemusModule>;
const wasmBinary = readFileSync(resolve(dir, 'ms20.wasm'));

type Values = Readonly<Record<string, number>>;

/** One machine with fixed random streams */
async function make(values: Values = {}) {
  const m = await factory({ wasmBinary });
  expect(m._lemus_create(RATE, 0)).toBe(0);
  const l = m._malloc(BLOCK * 4), r = m._malloc(BLOCK * 4), input = m._malloc(BLOCK * 4);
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
  };
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const db = (v: number) => 20 * Math.log10(v);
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

const cable = (name: string) => {
  const i = machine.params[index('in_esp')].choices!.indexOf(name as never);
  if (i < 0) throw new Error(`no cable ${name}`);
  return i;
};

describe('lemus MS-20', () => {
  it('has the table the wasm has', async () => {
    const { m } = await make();
    const wasm = Array.from({ length: m._lemus_get_num_params() }, (_, i) =>
      [m.UTF8ToString(m._lemus_param_name(i)), m._lemus_param_min(i), m._lemus_param_max(i), m._lemus_param_default(i), m._lemus_param_continuous(i)]);
    expect(wasm).toEqual(machine.params.map((p) => [p.name, p.min, p.max, p.def, 'continuous' in p ? 1 : 0]));
    for (const p of machine.params) if (p.choices) expect(p.choices.length, p.key).toBe(p.max - p.min + 1);
  });

  it('plays six octaves in tune, and folds notes beyond the Scale switches in by octaves', async () => {
    const off: string[] = [];
    for (const [note, sounding] of [[24, 24], [36, 36], [48, 48], [60, 60], [72, 72], [84, 84], [96, 96], [12, 24], [108, 96]]) {
      const s = await make();
      s.on(note);
      s.render(0.3);
      const hz = 440 * 2 ** ((sounding - 69) / 12);
      const cents = 1200 * Math.log2(frequency(s.render(0.5), hz) / hz);
      console.log(`[MEASURED] note ${note}: ${cents.toFixed(1)} cents from ${hz.toFixed(2)} Hz`);
      if (!(Math.abs(cents) < 10)) off.push(`note ${note}: ${cents.toFixed(1)}`);
    }
    expect(off).toEqual([]);
  });

  it('goes back to the octave of the note still held', async () => {
    const s = await make();
    const cents = (note: number) => { const hz = 440 * 2 ** ((note - 69) / 12); return Math.abs(1200 * Math.log2(frequency(s.render(0.5), hz) / hz)); };
    s.on(84); s.render(0.3);
    s.on(96); s.render(0.3); // the same key as 84
    expect(cents(96)).toBeLessThan(10);
    s.off(96); s.render(0.3);
    expect(cents(84)).toBeLessThan(10);
    s.on(60); s.render(0.3); // the highest key sounds
    expect(cents(84)).toBeLessThan(10);
    s.off(84); s.render(0.3);
    expect(cents(60)).toBeLessThan(10);
  });

  it('ends a note at its note-off, and every note at all-notes-off', async () => {
    const s = await make();
    s.on(48);
    const held = peak(s.render(0.5));
    expect(held).toBeGreaterThan(0.05);
    expect(s.m._lemus_lamps() & 1).toBe(1);
    s.off(48);
    s.render(3);
    expect(s.m._lemus_lamps() & 1).toBe(0);
    expect(peak(s.render(0.5))).toBeLessThan(held / 1000);
    s.on(84); s.on(96); s.on(60); // 84 and 96 are one key
    s.render(0.2);
    s.m._lemus_all_notes_off();
    s.render(3);
    expect(peak(s.render(0.5))).toBeLessThan(held / 1000);
  });

  it('strikes again when a tracker lets a note go and plays the next at the same instant', async () => {
    for (const [next, eg2_hold] of [[48, 0], [50, 0], [48, 3], [50, 10]]) {
      const s = await make({ eg2_attack: 0, eg2_decay: 3, eg2_sustain: 0, eg2_hold });
      s.on(48);
      const first = peak(s.render(0.1));
      s.render(1.9);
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
    const a = await make(), b = await make({ lpf_cutoff: 1, vco1_wave: 2 });
    a.on(48);
    b.on(55);
    const got = new Float32Array(want.length);
    for (let at = 0; at < got.length; at += BLOCK) { got.set(a.render(BLOCK / RATE), at); b.render(BLOCK / RATE); }
    expect(same(got, want)).toBe(true);
  });

  it('hears every knob, switch and patch input', async () => {
    const rich: Values = {
      vco1_wave: 2, vco1_pw: 4, vco2_wave: 0, vco2_level: 7, vco2_pitch: 3, portamento: 4, fm_mg: 3, fm_eg1: 3, eg1_delay: 1, eg1_attack: 3, eg1_release: 3,
      hpf_cutoff: 3, hpf_peak: 5, hpf_mg: 3, hpf_eg2: 3, lpf_cutoff: 5, lpf_peak: 5, lpf_mg: 3, lpf_eg2: 3, mg_freq: 7,
      eg2_hold: 1, eg2_attack: 1, eg2_decay: 2, eg2_sustain: 6, eg2_release: 3, esp_level: 6,
      in_ext_signal: cable('Signal Processor Amplifier'), in_esp: cable('Audio Input'),
    };
    // A control behind a jack is heard only with that jack in use.
    const using: Record<string, Values> = {
      wheel: { in_lpf_cutoff: cable('Control Wheel') },
      momentary: { in_lpf_cutoff: cable('Momentary Switch') },
      esp_lowcut: { in_ext_signal: cable('Signal Processor Band Pass') },
      esp_highcut: { in_ext_signal: cable('Signal Processor Band Pass') },
      esp_cvadj: { in_vco2_cv: cable('Signal Processor Frequency to Voltage') },
      esp_threshold: { in_eg1_trig: cable('Signal Processor Trigger') },
      in_sh: { in_total_ext: cable('Sample and Hold'), in_sh_clock: cable('Modulation Generator Rectangle') },
      in_sh_clock: { in_total_ext: cable('Sample and Hold'), in_sh: cable('Pink Noise') },
      in_mvca: { in_total_ext: cable('Modulation VCA'), in_mvca_control: cable('Control Wheel'), wheel: 0.8 },
      in_mvca_control: { in_total_ext: cable('Modulation VCA'), in_mvca: cable('Modulation Generator Triangle') },
    };
    const play = async (values: Values) => {
      const s = await make(values);
      s.on(48);
      const parts = [s.render(0.2, true)];
      s.on(55);
      parts.push(s.render(0.15, true));
      s.off(48); s.off(55);
      parts.push(s.render(0.1, true));
      const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    };
    const plain = await play(rich);
    expect(same(plain, await play(rich)), 'the same patch renders the same').toBe(true);
    const deaf: string[] = [];
    for (const p of machine.params) {
      const base: Values = using[p.key] ? { ...rich, ...using[p.key] } : rich;
      const now = base[p.key] ?? p.def;
      const other = 'continuous' in p ? now + (now > (p.min + p.max) / 2 ? -1 : 1) * 0.3 * (p.max - p.min)
        : p.section === 'Patch Panel' ? (now === cable('White Noise') ? 0 : cable('White Noise')) : now === p.max ? p.min : p.max;
      const a = base === rich ? plain : await play(base), b = await play({ ...base, [p.key]: other });
      const change = db(peak(a.map((v, i) => v - b[i])));
      if (!(change > -70)) deaf.push(`${p.key} ${change.toFixed(0)} dB`);
    }
    expect(deaf).toEqual([]);
  }, 240_000);

  it('reaches every output jack from a cable', async () => {
    // Two inputs that carry nothing without a cable. External Signal takes no steady voltage (mixer.cir), so the wheel and the
    // switch show at Initial Gain; the switch is open there, because pressed it is 0 V (machine.cpp, controlSample). The Signal
    // Processor is silent with its level at 0 (esp.cir, PVR7).
    const play = async (into: string, from: number) => {
      const s = await make({ esp_level: 8, in_esp: cable('Audio Input'), wheel: 0.5, in_mvca: cable('Pink Noise'), in_sh: cable('Pink Noise'), [into]: from,
        ...(into === 'in_ext_signal' ? { vco1_level: 0 } : { eg2_decay: 0, eg2_sustain: 0 }) });
      s.on(48);
      return s.render(0.3, true);
    };
    const heard = new Set<string>();
    for (const into of ['in_ext_signal', 'in_initial_gain']) {
      const without = await play(into, 0);
      for (const [i, name] of machine.params[index('in_esp')].choices!.entries())
        if (i > 0 && peak((await play(into, i)).map((v, at) => v - without[at])) > 1e-4) heard.add(name);
    }
    expect(machine.params[index('in_esp')].choices!.slice(1).filter((name) => !heard.has(name))).toEqual([]);
  }, 60_000);

  it('keeps a held note sounding when the filter revision or the power changes', async () => {
    const s = await make();
    s.on(48);
    const before = rmsDb(s.render(0.5));
    s.set({ filter_rev: 1 });
    s.render(0.5);
    expect(rmsDb(s.render(0.5))).toBeGreaterThan(before - 6);
    s.set({ volume: 0 });
    s.render(3);
    expect(rmsDb(s.render(0.5))).toBeLessThan(before - 50);
    s.set({ volume: 7 });
    s.off(48);
    s.render(2);
    s.on(48);
    s.render(0.5);
    expect(rmsDb(s.render(0.5))).toBeGreaterThan(before - 6);
  });

  it('has presets that name real controls, sound, differ and stay under full scale', async () => {
    const bad: string[] = [];
    const seen = new Map<string, number[]>();
    for (const preset of machine.presets) {
      for (const key of Object.keys(preset.values)) index(key);
      const s = await make();
      lemusPresetValues(machine, preset).forEach((v, i) => s.m._lemus_set_param(i, v));
      s.on(48);
      const out = s.render(2);
      const level = rmsDb(out), top = peak(out);
      console.log(`[MEASURED] ${preset.name}: ${level.toFixed(1)} dBFS RMS, peak ${db(top).toFixed(1)} dBFS, loudest 0.1 s ${Math.max(...Array.from({ length: 20 }, (_, i) => rmsDb(out.subarray(i * 4800, (i + 1) * 4800)))).toFixed(1)}`);
      if (!(level > -40)) bad.push(`${preset.name} is silent`);
      if (!(top < 1)) bad.push(`${preset.name} clips`);
      // Level in 20 steps of 0.1 s and brightness in the same steps: two presets are alike when both follow each other.
      const shape = Array.from({ length: 20 }, (_, i) => {
        const x = out.subarray(i * 4800, (i + 1) * 4800);
        let slope = 0;
        for (let k = 1; k < x.length; k++) slope += (x[k] - x[k - 1]) ** 2;
        const power = x.reduce((sum, v) => sum + v * v, 1e-9);
        return [10 * Math.log10(power), 10 * Math.log10(slope / power + 1e-9)];
      }).flat();
      for (const [name, other] of seen) {
        const distance = shape.reduce((sum, v, i) => sum + Math.abs(v - other[i]), 0) / shape.length;
        if (distance < 1) bad.push(`${preset.name} is like ${name}: ${distance.toFixed(2)} dB apart`);
      }
      seen.set(preset.name, shape);
    }
    expect(bad).toEqual([]);
  }, 60_000);
});

describe('the shared lemus worklet with the MS-20', () => {
  it('plays a note and reports the keyboard lamp', async () => {
    const { proc, send, posted } = await startWorklet('lemus', 'Lemus', undefined, 'ms20');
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
    await send({ type: 'setParams', values: machine.params.map((p) => p.def) });
    run(10);
    await send({ type: 'noteOn', note: 48, velocity: 100 });
    expect(run(100)).toBeGreaterThan(0.05);
    await send({ type: 'noteOff', note: 48 });
    run(100);
    const keyboard = (posted as Array<{ type?: string; lamps?: number }>).filter((m) => m.type === 'lamps').map((m) => m.lamps! & 1);
    expect(keyboard).toContain(1);
    expect(keyboard.at(-1)).toBe(0);
  });
});
