/**
 * The Faust Flute: our worklet and module against the module the plugin shipped (reference.wasm), sample by sample; the
 * pitch correction, which is ours; notes sent ahead, Stop, voices.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { FLUTE_PRESETS, FLUTE_PARAMS, fluteValues } from '../table';

const RATE = 48000, BLOCK = 128;
const folder = resolve(__dirname, '../../../../public/faust-flute');
const built = readFileSync(resolve(folder, 'FaustFlute.wasm'));
/** packages/faustFlute/fluteMIDI.wasm of the plugin, https://github.com/webaudiomodules/wam-examples at 2179e50cf7bb */
const reference = readFileSync(resolve(__dirname, 'reference.wasm'));

interface Layout { VOICE_BYTES: number; CONTROLS: Record<string, number> }
interface Processor {
  handleMessage(m: object): Promise<void>;
  process(i: unknown[], o: Float32Array[][]): boolean;
  voices: Array<{ state: number }>;
}
interface Module {
  init(at: number, rate: number): void;
  setParamValue(at: number, index: number, value: number): void;
  compute(at: number, frames: number, inputs: number, outputs: number): void;
}

const clock = { now: 0 };
let Flute!: (new () => Processor) & { layout: Layout };
{
  const scope = { AudioWorkletProcessor: class { port = { postMessage: (m: { type: string; message?: string }) => { if (m.type === 'error') throw new Error(m.message); } }; }, registerProcessor: (_: string, c: typeof Flute) => { Flute = c; }, sampleRate: RATE };
  const code = inlineWorkletImports(readFileSync(resolve(folder, 'FaustFlute.worklet.js'), 'utf8'), 'faust-flute').replaceAll(/\bcurrentTime\b/g, '__clock.now');
  new Function(...Object.keys(scope), '__clock', code)(...Object.values(scope), clock);
}

type Event = { at: number } & Record<string, unknown>;
/** Plays messages, each posted at its second */
async function flute(stored: number[] | undefined, events: Event[], seconds: number, wasmBinary: Uint8Array = built) {
  const p = new Flute();
  clock.now = 0;
  await p.handleMessage({ type: 'init', wasmBinary });
  await p.handleMessage({ type: 'setParams', values: fluteValues(stored) });
  const out = new Float32Array(Math.floor((seconds * RATE) / BLOCK) * BLOCK);
  const waiting = [...events];
  for (let i = 0; i < out.length; i += BLOCK) {
    clock.now = i / RATE;
    while (waiting.length > 0 && waiting[0].at <= clock.now) await p.handleMessage(waiting.shift()!);
    const left = new Float32Array(BLOCK), right = new Float32Array(BLOCK);
    p.process([], [[left, right]]);
    out.set(left, i);
    if (left.some((v, j) => v !== right[j])) throw new Error('left and right differ');
  }
  return { out, p };
}
const stored = (values: Readonly<Record<string, number>>): number[] => FLUTE_PARAMS.map((p) => values[p.key] ?? p.def);
const on = (at: number, note: number, more: object = {}): Event => ({ at, type: 'noteOn', note, velocity: 102, ...more });
const off = (at: number, note: number, more: object = {}): Event => ({ at, type: 'noteOff', note, ...more });
const rms = (x: Float32Array, from: number, to: number): number => {
  const part = x.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return Math.sqrt(part.reduce((s, v) => s + v * v, 0) / part.length);
};

/** Period by autocorrelation: the first peak nearly as high as the highest, between samples */
function pitch(x: Float32Array, from: number): number {
  const start = Math.round(from * RATE), n = 4000;
  const values: number[] = [];
  const LOW = 20, HIGH = 900;
  for (let lag = LOW; lag <= HIGH; lag++) {
    let s = 0, a = 0, b = 0;
    for (let i = start; i < start + n; i++) { s += x[i] * x[i + lag]; a += x[i] ** 2; b += x[i + lag] ** 2; }
    values.push(s / Math.sqrt(a * b));
  }
  const top = Math.max(...values);
  const i = values.findIndex((v, k) => k > 0 && k < values.length - 1 && v > top - 0.03 && v >= values[k - 1] && v >= values[k + 1]);
  return RATE / (LOW + i + (values[i - 1] - values[i + 1]) / 2 / (values[i - 1] - 2 * values[i] + values[i + 1]));
}
const cents = (hz: number, note: number): number => 1200 * Math.log2(hz / (440 * 2 ** ((note - 69) / 12)));

describe('the module', () => {
  it('has its controls and its size where the worklet looks for them', () => {
    const text = built.toString('latin1');
    const { CONTROLS, VOICE_BYTES } = Flute.layout;
    expect(text).toMatch(new RegExp(`"size": ?"?${VOICE_BYTES}"?`));
    for (const [name, index] of Object.entries(CONTROLS)) expect(text, name).toMatch(new RegExp(`/${name}", ?"index": ?"?${index}"?,`));
  });

  it('plays what the module of the plugin plays, sample for sample', async () => {
    const memory = new WebAssembly.Memory({ initial: 128, maximum: 128 });
    const { instance } = await WebAssembly.instantiate(reference, { env: { memory, _expf: Math.exp, _powf: Math.pow, _sinf: Math.sin, _tanf: Math.tan } }) as unknown as { instance: { exports: Module } };
    const dsp = instance.exports, AT = 65536;
    // Its gain and its gate lie at other addresses than ours
    const CONTROLS = Object.fromEntries(Object.keys(Flute.layout.CONTROLS).map((name) => [name, Number(new RegExp(`/${name}", ?"index": ?"?(\\d+)`).exec(reference.toString('latin1'))![1])]));
    let loudest = 0;
    for (const preset of FLUTE_PRESETS) {
      const values = { ...fluteValues(stored({ ...preset.values, in_tune: 0 })) };
      for (const note of [55, 72, 88]) {
        const { out } = await flute(stored({ ...preset.values, in_tune: 0 }), [on(0, note), off(0.5, note)], 0.7);
        dsp.init(AT, RATE);
        new Int32Array(memory.buffer).set([32, 544], 4);
        for (const [name, value] of Object.entries(values)) if (name in CONTROLS) dsp.setParamValue(AT, CONTROLS[name], value);
        dsp.setParamValue(AT, CONTROLS.freq, 440 * 2 ** ((note - 69) / 12));
        dsp.setParamValue(AT, CONTROLS.gain, 102 / 127);
        dsp.setParamValue(AT, CONTROLS.gate, 1);
        const block = new Float32Array(memory.buffer, 32, BLOCK);
        let largest = 0;
        for (let i = 0; i < out.length; i += BLOCK) {
          if (i / RATE >= 0.5) dsp.setParamValue(AT, CONTROLS.gate, 0);
          dsp.compute(AT, BLOCK, 0, 16);
          for (let j = 0; j < BLOCK; j++) largest = Math.max(largest, Math.abs(out[i + j] - block[j]));
        }
        expect(largest, `${preset.name}, note ${note}`).toBe(0);
        loudest = Math.max(loudest, rms(out, 0.2, 0.5));
      }
    }
    expect(loudest).toBeGreaterThan(0.1);
  }, 120_000);
});

describe('In Tune', () => {
  it('plays every note from C3 to C6 within 8 cents over the playing range of the mouth; the model alone is far off', async () => {
    let worst = 0;
    for (const mouth_position of [0.5, 0.65, 0.8]) {
      for (const note of [48, 55, 60, 67, 72, 79, 84]) {
        const { out } = await flute(stored({ mouth_position, vibrato_gain: 0 }), [on(0, note)], 0.8);
        const error = Math.abs(cents(pitch(out, 0.6), note));
        expect(error, `note ${note}, mouth ${mouth_position}`).toBeLessThan(8);
        worst = Math.max(worst, error);
      }
    }
    const { out } = await flute(stored({ in_tune: 0, vibrato_gain: 0 }), [on(0, 84)], 0.8);
    console.info(`[MEASURED] worst ${worst.toFixed(1)} cents; C6 without the correction ${cents(pitch(out, 0.6), 84).toFixed(0)} cents`);
    expect(cents(pitch(out, 0.6), 84)).toBeLessThan(-300);
  }, 120_000);

  it('bends and slides by the semitones asked for, and the next note starts without the slide', async () => {
    const plain = { vibrato_gain: 0 };
    expect(cents(pitch((await flute(stored({ ...plain, bend: 2 }), [on(0, 72)], 0.8)).out, 0.6), 74)).toBeCloseTo(0, -1);
    const slide = { at: 0.2, type: 'slide', ratio: 2 ** (5 / 12) };
    expect(cents(pitch((await flute(stored(plain), [on(0, 72), slide], 1)).out, 0.8), 77)).toBeCloseTo(0, -1);
    expect(cents(pitch((await flute(stored(plain), [on(0, 72), slide, off(0.4, 72), on(0.5, 72)], 1.3)).out, 1.1), 72)).toBeCloseTo(0, -1);
  }, 60_000);
});

describe('the worklet', () => {
  it('starts a note sent ahead on its frame, not on its block', async () => {
    const first = async (more: object) => (await flute(undefined, [on(0, 72, more)], 0.1)).out.findIndex((v) => v !== 0);
    // The tube itself needs a moment before anything comes out
    expect(await first({ time: 1000 / RATE })).toBe(await first({}) + 1000);
  });

  it('All Notes Off ends every note, takes back the ones sent ahead, and the voices go to rest', async () => {
    const { out, p } = await flute(undefined, [on(0, 60), on(0, 67), on(0, 72, { time: 0.6 }), { at: 0.3, type: 'allNotesOff' }], 1.5);
    expect(rms(out, 0.2, 0.3)).toBeGreaterThan(0.1);
    // Regression: the vibrato of the model never stops, and the plugin's voices hummed on at -42 dB
    expect(rms(out, 0.85, 1.5)).toBe(0);
    expect(p.voices.every((v) => v.state === -1)).toBe(true);
  });

  it('the pedal holds a released note', async () => {
    const { out } = await flute(stored({ sustain: 1 }), [on(0, 72), off(0.3, 72)], 0.8);
    expect(rms(out, 0.6, 0.8)).toBeGreaterThan(0.1);
  });

  it('plays 16 notes and gives the 17th the voice of the oldest', async () => {
    const { p } = await flute(undefined, Array.from({ length: 17 }, (_, i) => on(0, 50 + i)), 0.05);
    const notes = p.voices.map((v) => v.state);
    expect(notes).not.toContain(50);
    expect(notes).toContain(66);
    expect(new Set(notes).size).toBe(16);
  });

  it('stops for good on dispose', async () => {
    const { p } = await flute(undefined, [on(0, 60)], 0.05);
    await p.handleMessage({ type: 'dispose' });
    expect(p.process([], [[new Float32Array(BLOCK), new Float32Array(BLOCK)]])).toBe(false);
  });
});

describe('the presets', () => {
  it('all sound at C5', async () => {
    for (const { name, values } of FLUTE_PRESETS) {
      const { out } = await flute(stored(values), [on(0, 72)], 0.8);
      expect(20 * Math.log10(rms(out, 0.5, 0.8)), name).toBeGreaterThan(-22);
    }
  }, 60_000);
});
