// @vitest-environment node
/**
 * CEM3394 and SN76477 take frequencies in Hz, but the chip panel gave these knobs the range 0-1, so the whole
 * travel of the knob left the chip at the bottom of its range. Runs the shipped chip WASM.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHIP_SYNTH_DEFS } from '../chipParameters';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/sdk/mame';
import '@engine/registry/sdk/misc';
import { RDPIANO_PATCHES } from '@engine/rdpiano/RdPianoSynth';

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

async function load(name: string, dir = DIR, create = `create${name}Module`): Promise<ChipModule> {
  const js = readFileSync(resolve(dir, `${name}.js`), 'utf8').replace(/export default \w+;?/, '').replaceAll('import.meta.url', '"file:///x.js"');
  const factory = new Function(`${js}; return ${create};`)() as (o: object) => Promise<ChipModule>;
  // The build does not export its heap: take the memory from the instance.
  let memory: WebAssembly.Memory | undefined;
  const m = await factory({
    instantiateWasm(imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(resolve(dir, `${name}.wasm`))), imports);
      memory = Object.values(instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
      done(instance);
      return instance.exports;
    },
  });
  m.heap = () => memory!.buffer;
  return m;
}

/** Half a second of the chip with one knob set after the note starts, as a turned knob does. */
function render(m: ChipModule, cls: string, setup: Array<[number, number]>, id: number | null, value: number): Float32Array {
  const chip = new (m[cls] as new () => Chip)();
  chip.initialize(48000);
  chip.noteOn(45, 127);
  for (const [k, v] of setup) chip.setParameter(k, v);
  if (id !== null) chip.setParameter(id, value);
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

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const param = (type: string, key: string) => CHIP_SYNTH_DEFS[type].parameters.find((p) => p.key === key)!;

describe('CEM3394 waveform names', () => {
  it('each name is the shape the chip plays', async () => {
    const m = await load('CEM3394');
    const WAVE = 2, MIXER = 4, CUTOFF = 6;
    const label = (value: number) => param('CEM3394', 'wave_select').options!.find((o) => o.value === value)!.label;
    /** Peak over level: 1.73 for a triangle and a sawtooth, 1 for a square; and the biggest step between two samples. */
    const shape = (wave: number) => {
      const out = render(m, 'CEM3394Synth', [[MIXER, 0], [CUTOFF, 20000]], WAVE, wave).slice(FRAMES * 60);
      const mean = out.reduce((s, v) => s + v, 0) / out.length;
      const ac = out.map((v) => v - mean);
      const top = peak(ac);
      let step = 0;
      for (let i = 1; i < ac.length; i++) step = Math.max(step, Math.abs(ac[i] - ac[i - 1]) / top);
      return { crest: top / Math.max(rms(ac), 1e-9), step, level: rms(ac) };
    };
    const heard = Object.fromEntries([1, 2, 4].map((w) => [label(w), shape(w)]));
    expect(heard.Triangle.step).toBeLessThan(0.1);
    expect(heard.Sawtooth.step).toBeGreaterThan(0.5);
    expect(heard.Sawtooth.crest).toBeGreaterThan(1.5);
    expect(heard.Pulse.crest).toBeLessThan(1.5); // 1 for a square, plus the overshoot of the filter
    expect(shape(0).level).toBeLessThan(0.001);
    for (const w of [3, 5, 6]) expect(label(w).split('+')).toEqual([1, 2, 4].filter((bit) => w & bit).map(label));
  });
});

describe('YMOPQ pan', () => {
  it('turns off the right output, neither, then the left', async () => {
    const m = await load('YMOPQ');
    const PAN = 7, FEEDBACK = 1;
    const sides = (pan: number | null, after?: [number, number]) => {
      const chip = new (m.YMOPQSynth as new () => Chip)();
      chip.initialize(48000);
      if (pan !== null) chip.setParameter(PAN, pan);
      if (after) chip.setParameter(...after);
      chip.noteOn(57, 127);
      const l = m._malloc(FRAMES * 4), r = m._malloc(FRAMES * 4);
      let left = 0, right = 0;
      for (let block = 0; block < 90; block++) {
        chip.process(l, r, FRAMES);
        left = Math.max(left, peak(new Float32Array(m.heap(), l, FRAMES)));
        right = Math.max(right, peak(new Float32Array(m.heap(), r, FRAMES)));
      }
      return [left, right];
    };
    const both = sides(null);
    expect(both[0]).toBeGreaterThan(0.01);
    expect(both[1]).toBe(both[0]);
    expect(sides(param('MAMEYMOPQ', 'pan').default!)).toEqual(both);
    expect(sides(0)).toEqual([both[0], 0]);
    expect(sides(127)).toEqual([0, both[1]]);
    expect(sides(0, [FEEDBACK, 5])[1]).toBe(0); // the next knob keeps the side
  });
});

describe('YMOPQ vibrato depth', () => {
  it('stays when the tremolo depth or the reverb is set after it', async () => {
    const m = await load('YMOPQ');
    const play = (setup: Array<[number, number]>) => render(m, 'YMOPQSynth', setup, null, 0);
    const [RATE, PM, AM, REVERB] = [2, 3, 4, 5];
    const vibrato = play([[RATE, 7], [PM, 7]]);
    expect(change(vibrato, play([[RATE, 7], [PM, 0]]))).toBeGreaterThan(0.05);
    // The default patch has both at 0, so writing 0 changes nothing else
    expect(change(vibrato, play([[RATE, 7], [PM, 7], [AM, 0]]))).toBe(0);
    expect(change(vibrato, play([[RATE, 7], [PM, 7], [REVERB, 0]]))).toBe(0);
  });
});

describe('ES5503 volume', () => {
  it('sends the range of the chip and keeps the loudness of the default', async () => {
    const m = await load('ES5503');
    const VOLUME_ID = Number(/VOLUME: (\d+)/.exec(readFileSync(resolve(process.cwd(), 'src/engine/es5503/ES5503Synth.ts'), 'utf8'))![1]);
    const at = (v: number) => render(m, 'ES5503Synth', [], VOLUME_ID, v);
    const knob = param('MAMEES5503', 'volume').default!;
    const now = at(knob * 255), before = at(knob);
    const db = (x: Float32Array) => 20 * Math.log10(rms(x));
    expect(peak(now)).toBeLessThan(1);
    expect(db(now) + SynthRegistry.get('MAMEES5503')!.volumeOffsetDb!).toBeCloseTo(db(before) + 62, 1);
    expect(rms(at(127.5)) / rms(at(255))).toBeCloseTo(0.5, 1);
    // The ESQ-1 plays the same chip, sends it no volume, and is as loud
    const untouched = render(m, 'ES5503Synth', [], null, 0);
    expect(db(untouched) + SynthRegistry.get('MAMEDOC')!.volumeOffsetDb!).toBeCloseTo(db(now) + SynthRegistry.get('MAMEES5503')!.volumeOffsetDb!, 1);
    // A chord is as loud against one note as it was: nothing cuts it off at full scale
    const chord = (v: number) => {
      const chip = new (m.ES5503Synth as new () => Chip)();
      chip.initialize(48000);
      chip.setParameter(VOLUME_ID, v);
      for (let i = 0; i < 8; i++) chip.noteOn(36 + i * 4, 127);
      const l = m._malloc(FRAMES * 4), r = m._malloc(FRAMES * 4);
      let top = 0;
      for (let block = 0; block < 90; block++) {
        chip.process(l, r, FRAMES);
        top = Math.max(top, peak(new Float32Array(m.heap(), l, FRAMES)));
      }
      return top;
    };
    expect(chord(204) / chord(1)).toBeCloseTo(204, 0);
  });
});

interface Piano {
  initialize(rate: number): void;
  loadProgramROM(ptr: number, length: number): void;
  loadROMSet(set: number, ...rom: number[]): void;
  initMCU(): boolean;
  selectPatch(index: number): void;
  setParameter(id: number, value: number): void;
  noteOn(note: number, velocity: number): void;
  processJS(left: number, right: number, frames: number): void;
}

describe('Roland SA piano knobs', () => {
  it('names the presets of the synth', () => {
    expect(param('MAMERSA', 'preset').options!.map((o) => o.label)).toEqual(RDPIANO_PATCHES.map((p) => p.name));
  });

  // The ROMs are git-ignored: a checkout without them cannot run the chip.
  it.skipIf(!existsSync(resolve(process.cwd(), 'public/rdpiano/roms/RD200_B.bin')))('volume scales the sound and every preset sounds different', async () => {
    const m = await load('RdPiano', resolve(process.cwd(), 'public/rdpiano'), 'createRdPianoModule');
    const rom = (file: string): [number, number] => {
      const data = readFileSync(resolve(process.cwd(), 'public/rdpiano/roms', file));
      const ptr = m._malloc(data.length);
      new Uint8Array(m.heap()).set(data, ptr);
      return [ptr, data.length];
    };
    const program = rom('RD200_B.bin');
    const sets = [
      ['mks20_15179738.BIN', 'mks20_15179737.BIN', 'mks20_15179736.BIN', 'mks20_15179757.BIN'],
      ['mks20_15179741.BIN', 'mks20_15179740.BIN', 'mks20_15179739.BIN', 'mks20_15179757.BIN'],
      ['MK80_IC5.bin', 'MK80_IC6.bin', 'MK80_IC7.bin', 'MK80_IC18.bin'],
    ].map((files) => files.flatMap(rom));
    const VOLUME = 9;
    const play = (patch: number | null, volume: number) => {
      const chip = new (m.RdPianoSynth as new () => Piano)();
      chip.initialize(48000);
      chip.loadProgramROM(...program);
      sets.forEach((set, i) => chip.loadROMSet(i, ...set));
      expect(chip.initMCU()).toBe(true);
      chip.setParameter(VOLUME, volume);
      if (patch !== null) chip.selectPatch(patch);
      chip.noteOn(60, 100);
      const l = m._malloc(FRAMES * 4), r = m._malloc(FRAMES * 4);
      const out = new Float32Array(FRAMES * 187);
      for (let at = 0; at < out.length; at += FRAMES) {
        chip.processJS(l, r, FRAMES);
        out.set(new Float32Array(m.heap(), l, FRAMES), at);
      }
      return out;
    };
    const full = play(0, 1);
    expect(rms(full)).toBeGreaterThan(0.001);
    expect(rms(play(null, 1)) / rms(full)).toBeCloseTo(1, 1);
    const level = rms(play(0, 0.8)) / rms(full);
    expect(level).toBeCloseTo(0.8, 2);
    expect(rms(play(0, 0))).toBe(0);
    const patches = RDPIANO_PATCHES.map((_, i) => play(i, 1));
    const same: string[] = [];
    patches.forEach((a, i) => patches.slice(0, i).forEach((b, j) => { if (change(a, b) < 0.1) same.push(`${j}=${i}`); }));
    expect(patches.every((p) => rms(p) > 0.001)).toBe(true);
    expect(same).toEqual([]);
  }, 60_000);
});
