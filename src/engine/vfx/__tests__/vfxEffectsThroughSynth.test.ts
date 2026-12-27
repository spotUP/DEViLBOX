/**
 * The VFX effect chip through VFXSynth, on the shipped public/mame/MAMEChips.wasm and the owner's own firmware
 * (public/roms/vfx/vfx.zip, never in the repo; without the zip these tests skip): the effect menu the panel shows is
 * the firmware's, a chosen effect and a turned setting change what comes out, and a song saved with the three old
 * knobs (chorus, reverb, delay: never audible) still loads and plays.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const ZIP = resolve(process.cwd(), 'public/roms/vfx/vfx.zip');
const RATE = 48000;

async function firmware(): Promise<{ high: Uint8Array; low: Uint8Array }> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(readFileSync(ZIP));
  return { high: await zip.file('vfx210b-high.bin')!.async('uint8array'), low: await zip.file('vfx210b-low.bin')!.async('uint8array') };
}

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000, createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1 } }) }),
  noteToMidi: (n: number) => n,
  timeToSeconds: (t: number) => t,
}));
vi.mock('@engine/mame/MAMEROMLoader', () => ({
  loadVFXROMs: async () => {
    // two ROM bytes are one word, so this sine is 8 words long
    const wave = new Int8Array(0x4000);
    for (let i = 0; i < wave.length; i++) wave[i] = Math.round(100 * Math.sin((2 * Math.PI * i) / 16));
    return [new Uint8Array(wave.buffer)];
  },
  loadVFXFirmware: () => firmware(),
}));
import { MAMEEngine } from '@/engine/MAMEEngine';
import { VFXSynth } from '../VFXSynth';
import { parseVFXEffectTable, vfxEffectToUnit, vfxFieldToUnit, VFX_EFFECT_FIELDS } from '../vfxEffectTable';

let engine: MAMEEngine;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(process.cwd(), 'public', url.replace(/^.*mame\//, 'mame/')))));
  engine = MAMEEngine.getInstance();
  await engine.init();
  vi.spyOn(engine, 'attachRenderer').mockImplementation(() => null);
});
afterAll(() => vi.unstubAllGlobals());

/** Half a second of a held key, then half a second after its release, with the given stored parameters. */
async function play(parameters: Record<string, number>): Promise<Float32Array> {
  const synth = new VFXSynth();
  synth.applyParameters(parameters);
  await synth.init();
  const tick = (): void => (synth as unknown as { tick(seconds: number): void }).tick(0.01);
  synth.triggerAttack(69, undefined, 1);
  tick();
  const held = engine.render(synth.getHandle(), RATE / 2).left.slice();
  synth.triggerRelease(69);
  for (let i = 0; i < 400; i++) tick();
  const tail = engine.render(synth.getHandle(), RATE / 2).left.slice();
  synth.dispose();
  return Float32Array.from([...held, ...tail]);
}
const difference = (a: Float32Array, b: Float32Array): number => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);
const level = (a: Float32Array): number => a.reduce((sum, v) => sum + Math.abs(v), 0);

describe.skipIf(!existsSync(ZIP))('VFX effects', () => {
  it('reads the effect menu out of the firmware', async () => {
    const { high, low } = await firmware();
    const table = parseVFXEffectTable(high, low)!;
    expect(table.length).toBe(22);
    expect(table[0].firmwareName).toBe('LARGE.HALL.REVRB');
    expect(table[0].name).toBe('Large Hall Reverb');
    expect(table[21].name).toBe('Dirty Roto+Delay');
    expect(table.reduce((n, e) => n + e.fields.length, 0)).toBe(215);
    expect(Math.max(...table.map((e) => e.fields.length))).toBe(VFX_EFFECT_FIELDS);
    for (const effect of table) for (const field of effect.fields) {
      expect(field.label, effect.name).not.toBe('');
      expect(field.default, `${effect.name} ${field.label}`).toBeGreaterThanOrEqual(field.min);
      expect(field.default, `${effect.name} ${field.label}`).toBeLessThanOrEqual(field.max);
    }
    // two fields of the rotary speaker share setting byte 2
    const roto = table[20].fields;
    expect(roto.find((f) => f.label === 'Low Rotor')).toMatchObject({ setting: 2, mask: 0x80, options: ['Off', 'On'], default: 1 });
    expect(roto.find((f) => f.label === 'Stereo Width')).toMatchObject({ setting: 2, mask: 0x7f, min: 0, max: 127, default: 127 });
    expect(roto.find((f) => f.modulation)?.options?.[5]).toBe('Modulation Wheel');
  });

  it('is not the firmware layout: no table', () => {
    expect(parseVFXEffectTable(new Uint8Array(0x10000), new Uint8Array(0x10000))).toBeNull();
    expect(parseVFXEffectTable(new Uint8Array(4), new Uint8Array(4))).toBeNull();
  });

  it('a chosen effect and a turned setting are heard, and a song with the old three knobs plays as before', async () => {
    const { high, low } = await firmware();
    const hall = parseVFXEffectTable(high, low)![0];
    const decay = hall.fields.findIndex((f) => f.firmwareLabel === 'DECAY-TIME');
    expect(decay).toBeGreaterThanOrEqual(0);

    const dry = await play({});
    const old = await play({ chorus: 0.2, reverb: 0.3, delay: 0 });
    const reverb = await play({ effect: vfxEffectToUnit(0) });
    const short = await play({ effect: vfxEffectToUnit(0), [`fx${decay + 1}`]: vfxFieldToUnit(hall.fields[decay], hall.fields[decay].min) });
    const past = await play({ effect: vfxEffectToUnit(0), output: 0 });

    expect(level(dry)).toBeGreaterThan(1);
    expect(difference(dry, old)).toBe(0);
    expect(difference(dry, reverb)).toBeGreaterThan(1);
    // the hall rings on after the key; with the shortest decay it rings less
    const tailOf = (a: Float32Array): number => level(a.slice(RATE / 2 + RATE / 4));
    expect(tailOf(reverb)).toBeGreaterThan(tailOf(dry));
    expect(tailOf(short)).toBeLessThan(tailOf(reverb));
    // Voice Output on Dry: the voices pass the effect by
    expect(tailOf(past)).toBeLessThan(tailOf(reverb));
  });

  it('a modulation source the instrument has moves the effect; one it does not have is the same as Off', async () => {
    const { high, low } = await firmware();
    const table = parseVFXEffectTable(high, low)!;
    // every effect with a Modulation Source, at the firmware's own modulation amounts unless they are 0
    let moved = 0;
    for (const [number, effect] of table.entries()) {
      const source = effect.fields.findIndex((f) => f.modulation);
      if (source < 0) continue;
      const amounts = Object.fromEntries(effect.fields.flatMap((f, i) => (/MOD$/.test(f.firmwareLabel) && !f.options ? [[`fx${i + 1}`, 1]] : [])));
      const withSource = (choice: number): Promise<Float32Array> =>
        play({ effect: vfxEffectToUnit(number), ...amounts, [`fx${source + 1}`]: vfxFieldToUnit(effect.fields[source], choice) });
      const off = await withSource(11);
      const heard = [0, 1, 2].map(async (choice) => difference(off, await withSource(choice)));
      const fed = await Promise.all(heard);
      console.log(`${effect.name}: Key Gate ${fed[0].toFixed(2)}, Keyboard ${fed[1].toFixed(2)}, Velocity ${fed[2].toFixed(2)}`);
      if (fed.some((d) => d > 0.01)) moved++;
      expect(difference(off, await withSource(5))).toBe(0); // Modulation Wheel: no source in this instrument
    }
    expect(moved).toBeGreaterThan(0);
  }, 240_000);
});
