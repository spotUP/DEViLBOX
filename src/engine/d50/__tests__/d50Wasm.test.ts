// @vitest-environment node
/** The D-50 engine (d50-wasm) as the worklet runs it: the shipped WASM, fed with 448-byte patches. */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { D50_BLOCK, D50_INIT_PATCH } from '../d50Patch';

interface D50Module {
  _d50_create(rate: number): number;
  _d50_process(h: number, l: number, r: number, n: number): void;
  _d50_load_roms(h: number, a: number, aLength: number, b: number, bLength: number): number;
  _d50_has_roms(h: number): number;
  _d50_load_patch(h: number, bytes: number): void;
  _d50_set_byte(h: number, position: number, value: number): void;
  _d50_get_byte(h: number, position: number): number;
  _d50_note_on(h: number, note: number, velocity: number): void;
  _d50_note_off(h: number, note: number): void;
  _d50_all_notes_off(h: number): void;
  _d50_set_sustain(h: number, on: number): void;
  _d50_set_bend(h: number, value: number): void;
  _d50_voices(h: number): number;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
  HEAPU8: Uint8Array;
}

const PUBLIC = resolve(__dirname, '../../../../public');
const factory = new Function(`${readFileSync(`${PUBLIC}/d50/D50.js`, 'utf8')}\nreturn createD50;`)() as
  (config: { wasmBinary: Uint8Array }) => Promise<D50Module>;
const module = await factory({ wasmBinary: readFileSync(`${PUBLIC}/d50/D50.wasm`) });
const ROMS = [`${PUBLIC}/roms/d50/d50_ic30.bin`, `${PUBLIC}/roms/d50/d50_ic29.bin`];

const { patch: PATCH, upperPartial1: UP1, upperPartial2: UP2, upperCommon: UPPER } = D50_BLOCK;

/** The starting patch in Whole mode, in tune and dry, so that one tone plays alone. */
const DRY: Record<number, number> = { [PATCH + 18]: 0, [PATCH + 31]: 0, [UP1 + 1]: 50, [UP2 + 1]: 50, [UPPER + 45]: 0 };

const copyIn = (bytes: Uint8Array): number => {
  const p = module._malloc(bytes.length);
  module.HEAPU8.set(bytes, p);
  return p;
};

function engine(changes: Record<number, number> = {}, rate = 48000) {
  const h = module._d50_create(rate);
  const l = module._malloc(512), r = module._malloc(512);
  const patch = Uint8Array.from(D50_INIT_PATCH);
  for (const [position, value] of Object.entries({ ...DRY, ...changes })) patch[Number(position)] = value;
  module._d50_load_patch(h, copyIn(patch));
  return {
    h,
    run(seconds: number): Float32Array {
      const out = new Float32Array(Math.round(seconds * rate / 128) * 128);
      for (let i = 0; i < out.length; i += 128) {
        module._d50_process(h, l, r, 128);
        out.set(module.HEAPF32.subarray(l >> 2, (l >> 2) + 128), i);
      }
      return out;
    },
  };
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
/** Level of the sample-to-sample change against the level: rises with the treble. */
const brightness = (x: Float32Array) => rms(x.map((v, i) => (i ? v - x[i - 1] : 0))) / rms(x);

/** Fundamental: the first autocorrelation peak within 3 % of the highest, refined between samples. */
function pitchHz(x: Float32Array, rate: number): number {
  const at = (lag: number) => { let s = 0; for (let i = 0; i < 8192; i++) s += x[i] * x[i + lag]; return s; };
  const c = Array.from({ length: Math.ceil(rate / 40) }, (_, lag) => at(lag));
  const from = c.findIndex((v) => v < 0);
  const top = Math.max(...c.slice(from));
  const lag = c.findIndex((v, i) => i >= from && v > top * 0.97 && v >= c[i + 1] && v >= c[i - 1]);
  return rate / (lag + (c[lag - 1] - c[lag + 1]) / (2 * (c[lag - 1] - 2 * c[lag] + c[lag + 1])));
}

describe('D-50 engine', () => {
  it.each([[69, 440, 48000], [57, 220, 48000], [45, 110, 44100]])('key %i plays %i Hz at an output rate of %i', (key, hz, rate) => {
    const d = engine({}, rate);
    module._d50_note_on(d.h, key, 100);
    d.run(0.2);
    expect(Math.abs(1200 * Math.log2(pitchHz(d.run(0.5), rate) / hz))).toBeLessThan(5);
  });

  it('sounds without the ROMs from its starting patch', () => {
    const d = engine({ [PATCH + 18]: 1 });
    expect(rms(d.run(0.1))).toBe(0);
    module._d50_note_on(d.h, 57, 100);
    expect(rms(d.run(0.5))).toBeGreaterThan(0.02);
    expect(module._d50_has_roms(d.h)).toBe(0);
  });

  it('a sawtooth plays an octave above a square of the same Pitch Coarse', () => {
    const pitch = (wave: number) => {
      const d = engine({ [UP1]: 36, [UP2]: 36, [UP1 + 6]: wave, [UP2 + 6]: wave });
      module._d50_note_on(d.h, 57, 100);
      d.run(0.2);
      return pitchHz(d.run(0.5), 48000);
    };
    expect(pitch(1) / pitch(0)).toBeCloseTo(2, 2);
  });

  it('the filter cutoff byte darkens the next note, the volume byte the sounding one', () => {
    const d = engine();
    const strike = () => {
      module._d50_note_on(d.h, 57, 100);
      d.run(0.1);
      const x = d.run(0.2);
      module._d50_all_notes_off(d.h);
      d.run(3);
      return brightness(x);
    };
    const before = strike();
    for (const p of [UP1, UP2]) module._d50_set_byte(d.h, p + 13, 30);
    expect(strike()).toBeLessThan(before * 0.7);
    expect(module._d50_get_byte(d.h, UP1 + 13)).toBe(30);
    module._d50_note_on(d.h, 57, 100);
    expect(rms(d.run(0.1))).toBeGreaterThan(0.01);
    module._d50_set_byte(d.h, PATCH + 32, 0);
    d.run(0.1);
    expect(rms(d.run(0.1))).toBeLessThan(1e-4);
  });

  it('the first level envelope time slows the attack', () => {
    const start = (time: number) => {
      const d = engine({ [UP1 + 39]: time, [UP2 + 39]: time });
      module._d50_note_on(d.h, 57, 100);
      return rms(d.run(0.03));
    };
    expect(start(70)).toBeLessThan(start(0) * 0.25);
  });

  it('a released key ends and frees its voice; the hold pedal keeps it', () => {
    const d = engine();
    module._d50_set_sustain(d.h, 1);
    module._d50_note_on(d.h, 57, 100);
    d.run(0.2);
    module._d50_note_off(d.h, 57);
    d.run(2);
    expect(module._d50_voices(d.h)).toBe(1);
    module._d50_set_sustain(d.h, 0);
    d.run(3);
    expect(module._d50_voices(d.h)).toBe(0);
    expect(rms(d.run(0.1))).toBeLessThan(1e-4);
  });

  it('all notes off reaches every key', () => {
    const d = engine();
    for (const key of [48, 52, 55]) module._d50_note_on(d.h, key, 100);
    d.run(0.1);
    module._d50_all_notes_off(d.h);
    d.run(3);
    expect(module._d50_voices(d.h)).toBe(0);
  });

  it('two instances share nothing', () => {
    const a = engine(), b = engine({ [UP1 + 13]: 20, [UP2 + 13]: 20 }), alone = engine();
    module._d50_note_on(a.h, 57, 100);
    module._d50_note_on(alone.h, 57, 100);
    module._d50_note_on(b.h, 40, 100);
    const chunks = [0, 1, 2, 3].map(() => { b.run(0.05); return a.run(0.05); });
    expect(chunks).toEqual([0, 1, 2, 3].map(() => alone.run(0.05)));
  });

  // Roland's order: 0 Whole, 1 Dual, 2 Split, 3 Separate, 4 Whole-Solo, 5 Dual-Solo, 6 Split-Upper-Solo, 7 Split-Lower-Solo
  it.each([
    [0, 2, 'both keys on the upper tone'], [1, 4, 'both tones on both keys'], [2, 2, 'one tone per key'],
    [4, 1, 'one key at a time'], [5, 2, 'one key at a time, both tones'],
  ])('Key Mode %i holds %i voices for two keys either side of the split: %s', (mode, voices) => {
    const d = engine({ [PATCH + 18]: mode });
    module._d50_note_on(d.h, 48, 100);
    module._d50_note_on(d.h, 72, 100);
    d.run(0.2);
    expect(module._d50_voices(d.h)).toBe(voices);
  });

  it.each([[3, 'lower'], [6, 'upper'], [7, 'lower']])('Key Mode %i is a split that plays the %s tone solo', (mode, solo) => {
    const voices = (keys: number[]) => {
      const d = engine({ [PATCH + 18]: mode });
      for (const key of keys) module._d50_note_on(d.h, key, 100);
      d.run(0.2);
      return module._d50_voices(d.h);
    };
    expect([voices([40, 48]), voices([72, 79])]).toEqual(solo === 'lower' ? [1, 2] : [2, 1]);
  });

  it('the pitch bend covers the Bender Range of the patch', () => {
    const d = engine({ [PATCH + 26]: 12 });
    module._d50_note_on(d.h, 57, 100);
    module._d50_set_bend(d.h, 1);
    d.run(0.3);
    expect(Math.abs(1200 * Math.log2(pitchHz(d.run(0.5), 48000) / 440))).toBeLessThan(10);
  });

  it('refuses files that are not a PCM ROM', () => {
    const d = engine();
    const blank = copyIn(new Uint8Array(524288)), noise = copyIn(Uint8Array.from({ length: 524288 }, (_, i) => (i * i) >>> 13));
    expect(module._d50_load_roms(d.h, blank, 524288, blank, 524288)).toBe(0);
    expect(module._d50_load_roms(d.h, noise, 524288, noise, 524288)).toBe(0);
    expect(module._d50_load_roms(d.h, noise, 1000, noise, 1000)).toBe(0);
    expect(module._d50_has_roms(d.h)).toBe(0);
  });

  // The ROMs are Roland's and never in the repository: this runs only where the files lie in public/roms/d50.
  it.skipIf(!ROMS.every(existsSync))('a PCM partial is silent without the ROMs and sounds with them', () => {
    const pcm = { [UPPER + 10]: 2, [UP1 + 7]: 60, [UPPER + 47]: 0 }; // structure 3: partial 1 is PCM, alone in the balance
    const d = engine(pcm);
    module._d50_note_on(d.h, 60, 100);
    const without = rms(d.run(0.2));
    const [a, b] = ROMS.map((file) => copyIn(readFileSync(file)));
    expect(module._d50_load_roms(d.h, a, 524288, b, 524288)).toBe(1);
    module._d50_note_on(d.h, 60, 100);
    const loud = rms(d.run(0.2));
    expect(without).toBeLessThan(1e-4);
    expect(loud).toBeGreaterThan(0.01);
  });
});
