/**
 * The VFX effect chip (ES5510) in the shipped public/mame/MAMEChips.wasm. The user's own OS ROM loads and drives it, so
 * the tests of the 22 effects run only where public/roms/vfx/vfx.zip exists (git-ignored). The sound source is a
 * made-up wave played by real ES5506 voices.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000 }),
  noteToMidi: () => 60,
  timeToSeconds: (n: string) => Number(n),
}));
import { MAMEEngine } from '@/engine/MAMEEngine';
import { parseVFXEffectTable, vfxSettingByte, type VFXEffect } from '@/engine/vfx/vfxEffectTable';

interface VfxModule {
  wasmMemory: WebAssembly.Memory;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _mame_vfx_fx_set_firmware(high: number, highSize: number, low: number, lowSize: number): number;
  _mame_vfx_fx_select(handle: number, effect: number): number;
  _mame_vfx_fx_set_param(handle: number, index: number, value: number): number;
  _mame_vfx_fx_get_param(handle: number, index: number): number;
  _mame_vfx_set_output_rate(handle: number, rate: number): void;
}

const ZIP = resolve(process.cwd(), 'public/roms/vfx/vfx.zip');
const CLOCK = 15238095; // the real VFX: 10 MHz / 336 = 29762 frames a second
const CHIP_RATE = CLOCK / 512;
const EFFECTS = Array.from({ length: 22 }, (_, i) => i);
const BUS = { aux: 0, dry: 1, fx1: 2, fx2: 3 };
/** Half a second of broad sound, then the tail. */
const HELD = 15000;
const TAIL = 5000;
const WAVE_WORDS = 0x4000;

let engine: MAMEEngine;
let chip: VfxModule;

function setFirmware(high: Uint8Array, low: Uint8Array): number {
  const h = chip._malloc(high.length);
  const l = chip._malloc(low.length);
  new Uint8Array(chip.wasmMemory.buffer).set(high, h);
  new Uint8Array(chip.wasmMemory.buffer).set(low, l);
  const accepted = chip._mame_vfx_fx_set_firmware(h, high.length, l, low.length);
  chip._free(h);
  chip._free(l);
  return accepted;
}

function write16(handle: number, reg: number, value: number): void {
  engine.write(handle, reg * 4 + 2, value >> 8);
  engine.write(handle, reg * 4 + 3, value & 0xff);
}
function write32(handle: number, reg: number, value: number): void {
  for (let i = 0; i < 4; i++) engine.write(handle, reg * 4 + i, (value >>> (24 - 8 * i)) & 0xff);
}

/** One looped voice on one output pair, at the pitch of the wave. */
function play(handle: number, bus: number): void {
  write16(handle, 15, 0);
  write32(handle, 1, 0x800);
  write16(handle, 2, 0xd000);
  write16(handle, 4, 0xd000);
  write16(handle, 7, 0xffff);
  write16(handle, 9, 0xffff);
  write16(handle, 15, 0x20);
  write32(handle, 1, 0);
  write32(handle, 2, (WAVE_WORDS - 1) << 11);
  write32(handle, 3, 0);
  write16(handle, 15, 0);
  write16(handle, 0, 0x0308 | (bus << 10));
}
function stop(handle: number): void {
  write16(handle, 15, 0);
  write16(handle, 0, 3);
}

const create = () => engine.createInstance('vfx', CLOCK);
function take(handle: number, bus: number): Float32Array {
  play(handle, bus);
  const held = engine.render(handle, HELD);
  stop(handle);
  const tail = engine.render(handle, TAIL);
  engine.deleteInstance(handle);
  return Float32Array.from([...held.left, ...tail.left, ...held.right, ...tail.right]);
}
/** The sound of one effect, optionally with one setting changed. */
function takeEffect(effect: number, bus: number, setting?: { index: number; value: number }): Float32Array {
  const handle = create();
  expect(chip._mame_vfx_fx_select(handle, effect)).toBe(0);
  if (setting) expect(chip._mame_vfx_fx_set_param(handle, setting.index, setting.value)).toBe(0);
  return take(handle, bus);
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const difference = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i]));

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(process.cwd(), 'public', url.replace(/^.*mame\//, 'mame/')))));
  engine = MAMEEngine.getInstance();
  await engine.init();
  chip = (engine as unknown as { module: VfxModule }).module;
  const wave = new Int16Array(WAVE_WORDS + 8);
  let noise = 1;
  for (let i = 0; i < wave.length; i++) {
    noise = (noise * 1103515245 + 12345) & 0x7fffffff;
    wave[i] = Math.round(((i % 128) / 64 - 1) * 9000 + (noise / 0x40000000 - 1) * 3000);
  }
  engine.setRom(0, new Uint8Array(wave.buffer));
});
afterAll(() => vi.unstubAllGlobals());

describe('VFX without its firmware', () => {
  it('refuses a ROM that is not OS 2.10B, refuses the effects, and plays dry', () => {
    expect(setFirmware(new Uint8Array(0x10000), new Uint8Array(0x10000))).toBe(0);
    const handle = create();
    expect(chip._mame_vfx_fx_select(handle, 0)).toBe(-1);
    expect(chip._mame_vfx_fx_get_param(handle, 0)).toBe(-1);
    expect(rms(take(handle, BUS.fx1))).toBeGreaterThan(0.01);
  });

  it('every output pair is heard the same when no effect runs', () => {
    const aux = take(create(), BUS.aux);
    expect(peak(aux)).toBeGreaterThan(0.01);
    for (const bus of [BUS.dry, BUS.fx1, BUS.fx2]) expect(difference(take(create(), bus), aux)).toBe(0);
  });

  it('the output rate moves the length of a sound, not its shape', () => {
    // Twice the chip rate: every second frame is a chip frame, two frames later than without conversion.
    const plain = create();
    play(plain, BUS.aux);
    const chipFrames = engine.render(plain, 2000).left;
    const doubled = create();
    chip._mame_vfx_set_output_rate(doubled, CHIP_RATE * 2);
    play(doubled, BUS.aux);
    const frames = engine.render(doubled, 4000).left;
    let worst = 0;
    for (let i = 0; i < 1900; i++) worst = Math.max(worst, Math.abs(frames[2 * i + 5] - chipFrames[i]));
    expect(worst).toBeLessThan(1e-6);
    engine.deleteInstance(plain);
    engine.deleteInstance(doubled);
  });
});

describe.skipIf(!existsSync(ZIP))('VFX effects from the firmware', () => {
  let dry: Float32Array;
  let table: VFXEffect[];

  beforeAll(async () => {
    const zip = await JSZip.loadAsync(readFileSync(ZIP));
    const [high, low] = await Promise.all(['vfx210b-high.bin', 'vfx210b-low.bin'].map((name) => zip.file(name)!.async('uint8array')));
    expect(setFirmware(high, low)).toBe(1);
    table = parseVFXEffectTable(high, low)!;
    dry = take(create(), BUS.fx1);
  });

  it.each(EFFECTS)('effect %i loads without an error, sounds, does not clip and is not the dry sound', (effect) => {
    const wet = takeEffect(effect, BUS.fx1);
    expect(rms(wet)).toBeGreaterThan(0.005);
    expect(peak(wet)).toBeLessThan(0.99);
    expect(difference(wet, dry)).toBeGreaterThan(rms(dry) * 0.05);
  });

  it.each(EFFECTS)('a setting of effect %i changes its sound', (effect) => {
    const before = takeEffect(effect, BUS.fx1);
    const handle = create();
    chip._mame_vfx_fx_select(handle, effect);
    const defaults = Array.from({ length: 10 }, (_, i) => chip._mame_vfx_fx_get_param(handle, i));
    engine.deleteInstance(handle);
    // Half the default (or 0 and 1 swapped) stays inside the range of every setting, mode switches included.
    const heard = defaults.some((value, index) => {
      const after = takeEffect(effect, BUS.fx1, { index, value: value >> 1 || value ^ 1 });
      return difference(before, after) > rms(before) * 0.02;
    });
    expect(heard).toBe(true);
  });

  it('the Aux pair goes round the effect chip', () => {
    expect(difference(takeEffect(0, BUS.aux), take(create(), BUS.aux))).toBeLessThan(1e-3);
  });

  it('two instances at once sound as each alone', () => {
    const [a, b] = [create(), create()];
    chip._mame_vfx_fx_select(a, 0);
    chip._mame_vfx_fx_select(b, 13);
    play(a, BUS.fx1);
    play(b, BUS.fx1);
    const left: number[] = [];
    for (let done = 0; done < 6000; done += 500) {
      left.push(...engine.render(a, 500).left);
      engine.render(b, 500);
    }
    engine.deleteInstance(a);
    engine.deleteInstance(b);
    expect(difference(Float32Array.from(left), takeEffect(0, BUS.fx1).slice(0, 6000))).toBe(0);
  });

  // The panel's plot (components/instruments/curves/vfxCurves.ts): one click into FX1, measured on a chip of its own.
  const POINTS = 240;
  const PER_POINT = 248;
  const click = (effect: number, settings: number[]) =>
    engine.vfxEffectImpulse(effect, Uint8Array.from(settings), BUS.fx1 - 1, POINTS, PER_POINT, CHIP_RATE);

  it.each(EFFECTS)('effect %i answers one click, and one of its settings moves the answer', (effect) => {
    const entry = table[effect];
    const plain = click(effect, entry.defaults);
    expect(plain, 'the chip answered').not.toBeNull();
    expect(peak(plain!)).toBeGreaterThan(0);
    expect(peak(plain!)).toBeLessThanOrEqual(1);
    const moved = entry.fields.filter((field) => !field.modulation && field.max > field.min).map((field, i) => {
      const at = (unit: number) => click(effect, entry.defaults.map((_, setting) =>
        vfxSettingByte(entry, setting, entry.fields.map((f) => (f === field ? unit : undefined)))))!;
      return { field: field.label, i, change: difference(at(0), at(1)) };
    });
    console.log(`[vfx click] ${effect} ${entry.name}: highest ${(20 * Math.log10(peak(plain!))).toFixed(1)} dB; lowest to highest of each setting changes the answer by ${moved.map((m) => `${m.field} ${m.change.toExponential(1)}`).join(', ')}`);
    expect(moved.some((m) => m.change > 0)).toBe(true);
  });

  it('the click measurement leaves a playing instance as it was', () => {
    const handle = create();
    expect(chip._mame_vfx_fx_select(handle, 0)).toBe(0);
    play(handle, BUS.fx1);
    const first = engine.render(handle, 3000);
    expect(click(13, table[13].defaults)).not.toBeNull();
    const rest = engine.render(handle, 3000);
    engine.deleteInstance(handle);
    expect(difference(Float32Array.from([...first.left, ...rest.left]), takeEffect(0, BUS.fx1).slice(0, 6000))).toBe(0);
  });

  it('refuses an effect number and an input pair that do not exist', () => {
    expect(click(22, table[0].defaults)).toBeNull();
    expect(engine.vfxEffectImpulse(0, Uint8Array.from(table[0].defaults), 3, POINTS, PER_POINT, CHIP_RATE)).toBeNull();
  });
});
