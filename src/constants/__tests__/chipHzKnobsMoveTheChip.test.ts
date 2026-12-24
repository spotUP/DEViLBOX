// @vitest-environment node
/**
 * CEM3394 and SN76477 take frequencies in Hz, but the chip panel gave these knobs the range 0-1, so the whole
 * travel of the knob left the chip at the bottom of its range. Runs the shipped chip WASM.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHIP_SYNTH_DEFS } from '../chipParameters';

interface Chip {
  initialize(rate: number): void;
  noteOn(note: number, velocity: number): void;
  setParameter(id: number, value: number): void;
  setVolume?(level: number): void;
  process(left: number, right: number, frames: number): void;
}
interface ChipModule { heap(): ArrayBuffer; _malloc(bytes: number): number; [cls: string]: unknown }

const DIR = resolve(process.cwd(), 'public/mame');
const FRAMES = 128;

async function load(name: string): Promise<ChipModule> {
  const js = readFileSync(resolve(DIR, `${name}.js`), 'utf8').replace(/export default \w+;?/, '').replaceAll('import.meta.url', '"file:///x.js"');
  const factory = new Function(`${js}; return create${name}Module;`)() as (o: object) => Promise<ChipModule>;
  // The build does not export its heap: take the memory from the instance.
  let memory: WebAssembly.Memory | undefined;
  const m = await factory({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(resolve(DIR, `${name}.wasm`))), imports);
      memory = Object.values(instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
      done(instance);
      return instance.exports;
    },
  });
  m.heap = () => memory!.buffer;
  return m;
}

/** Half a second of the chip with one knob set after the note starts, as a turned knob does. */
function render(m: ChipModule, cls: string, setup: Array<[number, number]>, id: number, value: number): Float32Array {
  const chip = new (m[cls] as new () => Chip)();
  chip.initialize(48000);
  chip.noteOn(45, 127);
  for (const [k, v] of setup) chip.setParameter(k, v);
  chip.setParameter(id, value);
  const l = m._malloc(FRAMES * 4), r = m._malloc(FRAMES * 4);
  const out = new Float32Array(FRAMES * 187);
  for (let at = 0; at < out.length; at += FRAMES) {
    chip.process(l, r, FRAMES);
    out.set(new Float32Array(m.heap(), l, FRAMES), at);
  }
  return out;
}
const peak = (a: Float32Array) => a.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
/** Loudness of the difference between two renders, relative to the louder one. */
const change = (a: Float32Array, b: Float32Array) => {
  const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  return rms(a.map((v, i) => v - b[i])) / Math.max(rms(a), rms(b), 1e-9);
};

// synth type, knob key, module, class, C++ parameter id, chip state that lets the knob be heard (mixer mode 4: 0 VCO, 1 SLF, 2 noise)
const KNOBS: Array<[string, string, string, string, number, Array<[number, number]>]> = [
  ['CEM3394', 'vco_frequency', 'CEM3394', 'CEM3394Synth', 0, []],
  ['CEM3394', 'cutoff', 'CEM3394', 'CEM3394Synth', 6, []],
  ['MAMESN76477', 'vco_freq', 'SN76477', 'SN76477Synth', 0, [[4, 0], [5, 2]]],
  ['MAMESN76477', 'slf_freq', 'SN76477', 'SN76477Synth', 1, [[4, 1], [5, 2]]],
  ['MAMESN76477', 'noise_freq', 'SN76477', 'SN76477Synth', 2, [[4, 2], [5, 2]]],
  ['MAMESN76477', 'noise_filter_freq', 'SN76477', 'SN76477Synth', 9, [[4, 2], [5, 2]]],
];

describe('chip knobs that set a frequency', () => {
  it.each(KNOBS)('%s %s: the middle and the top of the knob sound different', async (type, key, name, cls, id, setup) => {
    const def = CHIP_SYNTH_DEFS[type].parameters.find((p) => p.key === key)!;
    const m = await load(name);
    const middle = render(m, cls, setup, id, Math.sqrt(Math.max(def.min!, 0.01) * def.max!));
    const top = render(m, cls, setup, id, def.max!);
    expect(Math.max(peak(middle), peak(top))).toBeGreaterThan(0.01);
    expect(change(middle, top)).toBeGreaterThan(0.1);
    expect(def.default).toBeGreaterThanOrEqual(def.min!);
    expect(def.default).toBeLessThanOrEqual(def.max!);
    expect(def.max).toBeGreaterThan(1);
  });
});

describe('CEM3394 volume', () => {
  /** Level (RMS) of a 110 Hz note after `play` has set up the chip. */
  async function level(play: (chip: Chip) => void): Promise<number> {
    const m = await load('CEM3394');
    const chip = new (m.CEM3394Synth as new () => Chip)();
    chip.initialize(48000);
    play(chip);
    const l = m._malloc(FRAMES * 4), r = m._malloc(FRAMES * 4);
    let sum = 0;
    for (let block = 0; block < 187; block++) {
      chip.process(l, r, FRAMES);
      sum = new Float32Array(m.heap(), l, FRAMES).reduce((s, v) => s + v * v, sum);
    }
    return Math.sqrt(sum / (187 * FRAMES));
  }
  const FINAL_GAIN = 7;
  const FULL = 0.1263; // -17.97 dB: every note at full velocity before the knob worked

  it.each(['before', 'after'] as const)('the knob goes from silent to full in even steps, set %s the note', async (when) => {
    for (const knob of [0, 0.01, 0.25, 0.5, 0.75, 1]) {
      const got = await level((chip) => {
        if (when === 'before') chip.setParameter(FINAL_GAIN, knob);
        chip.noteOn(45, 127);
        if (when === 'after') chip.setParameter(FINAL_GAIN, knob);
      });
      expect(got, `knob ${knob}`).toBeCloseTo(FULL * knob, 3);
    }
  });

  it('a soft note stays soft when the knob is turned', async () => {
    const soft = await level((chip) => { chip.noteOn(45, 64); chip.setParameter(FINAL_GAIN, 1); });
    expect(soft).toBeCloseTo(FULL * (64 / 127) ** 2, 3);
  });

  it('a volume command sets the note level, a cut is silent and the next note is back', async () => {
    expect(await level((chip) => { chip.noteOn(45, 127); chip.setVolume!(0); })).toBe(0);
    const half = await level((chip) => { chip.noteOn(45, 127); chip.setVolume!(0.5); });
    const soft = await level((chip) => chip.noteOn(45, 64));
    expect(half / soft).toBeCloseTo((0.5 / (64 / 127)) ** 2, 2);
    const next = await level((chip) => { chip.setParameter(FINAL_GAIN, 0.8); chip.noteOn(45, 127); chip.setVolume!(0); chip.noteOn(45, 127); });
    expect(next).toBeCloseTo(FULL * 0.8, 3);
  });
});
