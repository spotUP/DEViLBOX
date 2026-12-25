// @vitest-environment node
/**
 * The D-50 preset bank, rendered through the shipped engine: every preset sounds without a ROM unless it says it
 * needs one, no two are the same, all play at one level, and a four-key chord stays clear of full scale.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { D50_INIT_PATCH, d50ByteKey } from '../d50Patch';
import { D50_USED_BYTES } from '../d50Params';
import { D50_PRESETS, d50PresetParameters } from '../d50Presets';
import { D50_BANKS } from '../d50BankPresets';
import { FACTORY_PRESETS, PRESET_CATEGORIES, getFactoryPresetGroupKey, getFirstPresetForSynthType } from '@constants/factoryPresets';

interface D50Module {
  _d50_create(rate: number): number;
  _d50_process(h: number, l: number, r: number, n: number): void;
  _d50_load_roms(h: number, a: number, aLength: number, b: number, bLength: number): number;
  _d50_load_patch(h: number, bytes: number): void;
  _d50_note_on(h: number, note: number, velocity: number, channel: number): void;
  _malloc(n: number): number;
  HEAPF32: Float32Array;
  HEAPU8: Uint8Array;
}

const PUBLIC = resolve(__dirname, '../../../../public');
const factory = new Function(`${readFileSync(`${PUBLIC}/d50/D50.js`, 'utf8')}\nreturn createD50;`)() as
  (config: { wasmBinary: Uint8Array }) => Promise<D50Module>;
const module = await factory({ wasmBinary: readFileSync(`${PUBLIC}/d50/D50.wasm`) });
const ROMS = [`${PUBLIC}/roms/d50/d50_ic30.bin`, `${PUBLIC}/roms/d50/d50_ic29.bin`];
const HAS_ROMS = ROMS.every((file) => existsSync(file));

const copyIn = (bytes: Uint8Array): number => {
  const p = module._malloc(bytes.length);
  module.HEAPU8.set(bytes, p);
  return p;
};
const left = module._malloc(512), right = module._malloc(512);
const romAt = HAS_ROMS ? ROMS.map((file) => copyIn(readFileSync(file))) : [];

const RATE = 48000;
const WINDOW = 0.3 * RATE;
/** Keys held for two seconds: both channels, the peak, and the loudest 300 ms in dB. */
function render(patch: Uint8Array, keys: number[], withRoms = false) {
  const h = module._d50_create(RATE);
  if (withRoms) module._d50_load_roms(h, romAt[0], 524288, romAt[1], 524288);
  module._d50_load_patch(h, copyIn(patch));
  for (const key of keys) module._d50_note_on(h, key, 100, 0);
  const length = 750 * 128;
  const samples = new Float32Array(length * 2);
  for (let i = 0; i < length; i += 128) {
    module._d50_process(h, left, right, 128);
    samples.set(module.HEAPF32.subarray(left >> 2, (left >> 2) + 128), i);
    samples.set(module.HEAPF32.subarray(right >> 2, (right >> 2) + 128), length + i);
  }
  let peak = 0, loudest = 0;
  const power = new Float64Array(length + 1);
  for (let i = 0; i < length; i++) {
    peak = Math.max(peak, Math.abs(samples[i]), Math.abs(samples[length + i]));
    power[i + 1] = power[i] + (samples[i] ** 2 + samples[length + i] ** 2) / 2;
  }
  for (let i = 0; i + WINDOW <= length; i += 480) loudest = Math.max(loudest, (power[i + WINDOW] - power[i]) / WINDOW);
  return { samples, peak, level: 10 * Math.log10(loudest + 1e-30) };
}

const key = (group: string): number => (group === 'Basses' ? 36 : 60);
const chord = (group: string): number[] => (group === 'Basses' ? [36, 43, 48, 52] : [48, 55, 60, 64]);
/** The instrument plays 8 dB above the engine (registry offset 16 dB, preset volume -8 dB). */
const FULL_SCALE = 10 ** (-8 / 20);
const OWN = D50_PRESETS.filter((p) => !p.needsRom);
const WITH_ROM = D50_PRESETS.filter((p) => p.needsRom);
const d50Factory = FACTORY_PRESETS.filter((p) => p.synthType === 'D50');

describe('D-50 presets of our own', () => {
  it('32 need no ROM, in seven groups; at most 8 more need the wave ROMs', () => {
    const count = (group: string) => OWN.filter((p) => p.group === group).length;
    expect(OWN).toHaveLength(32);
    expect(['Pads', 'Keys and Bells', 'Basses', 'Leads', 'Strings and Brass', 'Organs', 'Effects and Textures'].map(count)).toEqual([6, 5, 5, 5, 4, 3, 4]);
    expect(WITH_ROM.length).toBeLessThanOrEqual(8);
    expect(new Set(D50_PRESETS.map((p) => p.name)).size).toBe(D50_PRESETS.length);
  });

  it('every preset writes every patch byte and the panel volume, so nothing of the previous one stays', () => {
    for (const p of D50_PRESETS) {
      expect(Object.keys(d50PresetParameters(p.bytes)).sort(), p.name).toEqual([...D50_USED_BYTES.map(d50ByteKey), 'volume'].sort());
    }
  });

  const rendered = OWN.map((p) => ({ name: p.name, ...render(p.bytes, [key(p.group)]) }));

  it('every preset without ROM sounds, and no two render the same', () => {
    for (const r of rendered) expect(r.level, r.name).toBeGreaterThan(-45);
    for (let a = 0; a < rendered.length; a++) {
      for (let b = a + 1; b < rendered.length; b++) {
        const one = rendered[a].samples, other = rendered[b].samples;
        let differing = 0;
        for (let i = 0; i < one.length; i += 7) if (Math.abs(one[i] - other[i]) > 1e-4) differing++;
        expect(differing, `${rendered[a].name} and ${rendered[b].name}`).toBeGreaterThan(1000);
      }
    }
  });

  it('all play within 6 dB of each other and of the starting patch', () => {
    const levels = [...rendered.map((r) => r.level), render(D50_INIT_PATCH, [60]).level];
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(6);
  });

  it('a four-key chord does not clip', () => {
    for (const p of OWN) expect(render(p.bytes, chord(p.group)).peak, p.name).toBeLessThan(FULL_SCALE);
  });

  it.skipIf(!HAS_ROMS)('the presets that need the wave ROMs differ with them, sit at the same level and do not clip', () => {
    const levels = rendered.map((r) => r.level);
    for (const p of WITH_ROM) {
      const dry = render(p.bytes, [60]), wet = render(p.bytes, [60], true);
      expect(wet.samples, p.name).not.toEqual(dry.samples);
      expect(wet.level, p.name).toBeGreaterThan(Math.max(...levels) - 6);
      expect(wet.level, p.name).toBeLessThan(Math.min(...levels) + 6);
      expect(render(p.bytes, chord(p.group), true).peak, p.name).toBeLessThan(FULL_SCALE);
    }
  });
});

describe('D-50 supplied banks', () => {
  const patches = D50_BANKS.flatMap((bank) => bank.patches.map((patch, place) =>
    ({ bank, place, bytes: Uint8Array.from(atob(patch), (c) => c.charCodeAt(0)) })));

  it('three banks of 64 patches of 448 bytes', () => {
    expect(D50_BANKS.map((b) => b.patches.length)).toEqual([64, 64, 64]);
    for (const p of patches) expect(p.bytes).toHaveLength(448);
  });

  it('without ROM exactly the patches marked as needing it are silent, and none clips', () => {
    for (const p of patches) {
      const r = render(p.bytes, [60]);
      expect(r.peak < 1e-5, `${p.bank.group} ${p.place + 1}`).toBe(p.bank.needsRom.includes(p.place));
      expect(r.peak, `${p.bank.group} ${p.place + 1}`).toBeLessThan(1);
    }
  });

  it.skipIf(!HAS_ROMS)('with the ROMs every patch sounds', () => {
    for (const p of patches) expect(render(p.bytes, [60], true).peak, `${p.bank.group} ${p.place + 1}`).toBeGreaterThan(1e-5);
  });
});

describe('D-50 presets in the app lists', () => {
  it('the instrument editor list and the add-instrument list hold the starting patch, our 40 and the 192 supplied', () => {
    expect(d50Factory).toHaveLength(1 + D50_PRESETS.length + 192);
    expect(PRESET_CATEGORIES['Roland D-50']).toEqual(d50Factory);
    expect(new Set(d50Factory.map((p) => p.name)).size).toBe(d50Factory.length);
    expect(new Set(d50Factory.map((p) => getFactoryPresetGroupKey(p)?.category))).toEqual(
      new Set(['DEViLBOX', 'Voltage Drift (Carl Johnson)', 'Descent into Madness (Carl Johnson)', 'Factory Patches']));
  });

  it('a preset that needs the wave ROMs says so in its name', () => {
    const marked = d50Factory.filter((p) => p.name?.endsWith('(needs wave ROM)'));
    expect(marked).toHaveLength(WITH_ROM.length + D50_BANKS.reduce((n, b) => n + b.needsRom.length, 0));
  });

  it('"D50 Init" and a new D-50 are the same sound at the same level: the starting patch', () => {
    const init = d50Factory.find((p) => p.name === 'D50 Init')!;
    expect(getFirstPresetForSynthType('D50')).toBe(init);
    expect(init.volume).toBe(-8);
    expect(init.parameters).toEqual(d50PresetParameters(D50_INIT_PATCH));
    for (const p of d50Factory) expect(p.volume, p.name).toBe(-8);
  });
});
