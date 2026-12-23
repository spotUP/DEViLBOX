// @vitest-environment node
/**
 * Every generated dub sound of every chip family, rendered offline by the shipped Furnace dispatch WASM (no
 * mocks) from the same commands FurnaceDubSynths sends: it sounds, it stops after its release, the siren plays
 * the pitch it is told, and the peak used to level it is the measured one.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import {
  CHIP_DUB_FAMILIES, heldCommands, heldNote, midiOfNoteByte, playedMidi, shotCommands,
  type ChipCommand, type ChipDubFamily, type ChipUploads, type HeldSound, type ShotSound,
} from '../chipDubSynths';
import { DivCmd } from '@/engine/furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';

const DIR = resolve(__dirname, '../../../../public/furnace-dispatch');
const RATE = 44100;
const BLOCK = 735; // one 60 Hz tick
/** The worklet's POST_AMP for these chips. */
const POST_AMP: Readonly<Record<number, number>> = { [P.NES]: 2, [P.YM2612]: 2, [P.POKEY]: 2, [P.SMS]: 1.5, [P.OPLL]: 1.5 };
const postAmp = (platform: number): number => POST_AMP[platform] ?? 1;

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadWasm(): Promise<{ m: any; heap: () => ArrayBuffer }> {
  const jsCode = readFileSync(resolve(DIR, 'FurnaceDispatch.js'), 'utf8');
  const wasmBinary = readFileSync(resolve(DIR, 'FurnaceDispatch.wasm'));
  const factory = new Function('require', '__dirname', '__filename', `${jsCode}; return createFurnaceDispatch;`)(
    createRequire(import.meta.url), DIR, resolve(DIR, 'FurnaceDispatch.js'));
  let mem: WebAssembly.Memory | null = null;
  const orig = WebAssembly.instantiate;
  (WebAssembly as any).instantiate = async (...a: any[]) => {
    const r = await (orig as any)(...a);
    mem = (r.instance ?? r).exports.memory;
    return r;
  };
  let m: any;
  try { m = await factory({ wasmBinary, print: () => {}, printErr: () => {} }); } finally { (WebAssembly as any).instantiate = orig; }
  return { m, heap: () => mem!.buffer };
}

/** Left output of `seconds` of the chip playing `commands`. */
async function render(f: ChipDubFamily, commands: ChipCommand[], seconds: number): Promise<Float32Array> {
  const { m, heap } = await loadWasm();
  m._furnace_init(RATE);
  const h = m._furnace_dispatch_create(f.platform, RATE);
  expect(h).toBeGreaterThan(0);
  const send = (name: string) => (index: number, data: Uint8Array): void => {
    const p = m._malloc(data.length);
    new Uint8Array(heap()).set(data, p);
    m[name](h, index, p, data.length);
    m._free(p);
  };
  const uploads: ChipUploads = {
    setInstrumentFull: send('_furnace_dispatch_set_instrument_full'),
    setAmigaInstrument: send('_furnace_dispatch_set_amiga_instrument'),
    setGBInstrument: send('_furnace_dispatch_set_gb_instrument'),
    setWavetable: send('_furnace_dispatch_set_wavetable'),
    setSample: send('_furnace_dispatch_set_sample'),
    renderSamples: () => m._furnace_dispatch_render_samples(h),
  };
  f.upload(uploads, f.platform);
  const outL = m._malloc(BLOCK * 4), outR = m._malloc(BLOCK * 4);
  const ticks = Math.ceil(seconds * 60);
  const out = new Float32Array(ticks * BLOCK);
  let next = 0;
  for (let t = 0; t < ticks; t++) {
    for (; next < commands.length && commands[next].at * 60 <= t + 1e-6; next++) {
      const c = commands[next];
      m._furnace_dispatch_cmd(h, c.cmd, c.chan, c.v1, c.v2);
    }
    m._furnace_dispatch_tick(h);
    m._furnace_dispatch_render(h, outL, outR, BLOCK);
    out.set(new Float32Array(heap(), outL, BLOCK), t * BLOCK);
  }
  return out.map((x) => x * postAmp(f.platform));
}

/** Loudest swing around the mean of each tick: a chip's resting DC level is not sound. */
function swing(audio: Float32Array, from: number, to: number): number {
  let peak = 0;
  for (let b = Math.floor(from * 60); b < Math.floor(to * 60); b++) {
    const s = audio.subarray(b * BLOCK, (b + 1) * BLOCK);
    const mean = s.reduce((a, x) => a + x, 0) / s.length;
    for (const x of s) peak = Math.max(peak, Math.abs(x - mean));
  }
  return peak;
}

/** Strength of one frequency in a slice, Hann windowed. */
function partial(audio: Float32Array, hz: number): number {
  const mean = audio.reduce((a, x) => a + x, 0) / audio.length;
  let re = 0, im = 0;
  audio.forEach((x, i) => {
    const v = (x - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / audio.length));
    re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
  });
  return Math.hypot(re, im);
}

/** Which multiple of the asked pitch is loudest: 1 when the sound is in tune, 2 an octave high, 0.5 an octave low. */
function loudestMultiple(audio: Float32Array, midi: number): number {
  const hz = 440 * 2 ** ((midi - 69) / 12);
  const seconds = Math.max(0.08, 11 / hz);
  const slice = audio.subarray(RATE * 0.2, RATE * (0.2 + seconds));
  const multiples = [0.5, 1, 2, 3, 4, 5, 7];
  return multiples.reduce((best, k) => (partial(slice, hz * k) > partial(slice, hz * best) ? k : best));
}

/** Rising crossings of the mean per second, with hysteresis. */
function frequency(audio: Float32Array): number {
  const mean = audio.reduce((a, x) => a + x, 0) / audio.length;
  const gate = audio.reduce((a, x) => Math.max(a, Math.abs(x - mean)), 0) * 0.3;
  let count = 0, low = false;
  for (const x of audio) {
    if (x - mean < -gate) low = true;
    else if (low && x - mean > gate) { count++; low = false; }
  }
  return (count * RATE) / audio.length;
}

const NAMES: ReadonlyMap<number, string> = new Map([
  [P.AMIGA, 'Amiga'], [P.OPL3, 'OPL'], [P.NES, 'NES'], [P.AY8910, 'AY'], [P.GB, 'Game Boy'],
  [P.SMS, 'Sega PSG'], [P.YM2612, 'Genesis'], [P.SNES, 'SNES'], [P.PCE, 'PC Engine'], [P.POKEY, 'POKEY'], [P.SCC, 'SCC'],
  [P.OPLL, 'OPLL'], [P.YM2203, 'OPN'], [P.YM2151, 'OPM'],
]);
const SHOTS: ReadonlyArray<[ShotSound, ms: number, midi: number]> = [
  ['ping', 200, 84], ['snare', 80, 36], ['subSwell', 400, 33], ['radioRiser', 1200, 36], ['subBooster', 120, 33], ['slam', 250, 33],
];
const HELD: readonly HeldSound[] = ['siren', 'oscBass', 'crushBass'];

describe.each([...CHIP_DUB_FAMILIES.values()].map((f): [string, ChipDubFamily] => [NAMES.get(f.platform)!, f]))('%s dub sounds', (name, f) => {
  const checkPeak = (sound: HeldSound | ShotSound, peak: number): void => {
    console.log(`[chip-dub] ${name} ${sound} peak ${peak.toFixed(3)}`);
    expect(peak).toBeGreaterThan(0.01);
    expect(peak / f.peaks[sound]).toBeGreaterThan(0.8);
    expect(peak / f.peaks[sound]).toBeLessThan(1.25);
  };

  it.each(SHOTS)('%s sounds, then stops', async (sound, ms, midi) => {
    const sec = ms / 1000;
    const audio = await render(f, shotCommands(f, sound, ms, midi), sec + 1);
    const peak = swing(audio, 0, sec);
    expect.soft(swing(audio, sec + 0.5, sec + 1)).toBeLessThan(peak / 50);
    checkPeak(sound, peak);
  });

  it.each(HELD)('%s holds, then stops on release', async (sound) => {
    const midi = sound === 'siren' ? midiOfNoteByte(0x80) : midiOfNoteByte(0x60);
    const release: ChipCommand = { at: 1.5, cmd: DivCmd.NOTE_OFF, chan: f[sound].chan, v1: 0, v2: 0 };
    const audio = await render(f, [...heldCommands(f, sound, midi), release], 2.5);
    const peak = swing(audio, 0, 1.4);
    expect.soft(swing(audio, 1, 1.4)).toBeGreaterThan(peak * 0.5);
    expect.soft(swing(audio, 2, 2.5)).toBeLessThan(peak / 50);
    checkPeak(sound, peak);
  });

  it('every tuned sound plays the pitch it is told, not an octave beside it', async () => {
    for (const [sound, midi] of [['siren', 68], ['oscBass', 36], ['crushBass', 36]] as const) {
      expect.soft(loudestMultiple(await render(f, heldCommands(f, sound, midi), 0.7), playedMidi(f[sound], midi)), sound).toBe(1);
    }
    for (const [sound, midi] of [['ping', 84], ['subSwell', 33]] as const) {
      expect.soft(loudestMultiple(await render(f, shotCommands(f, sound, 1200, midi), 0.7), playedMidi(f.tone, midi)), sound).toBe(1);
    }
  });

  it('the siren plays its pitch and sweeps without a new key-on', async () => {
    const midi = midiOfNoteByte(0x80); // 415 Hz
    const up: ChipCommand = { at: 0.5, cmd: DivCmd.LEGATO, chan: f.siren.chan, v1: heldNote(f, 'siren', midi + 12), v2: 0 };
    const audio = await render(f, [...heldCommands(f, 'siren', midi), up], 1);
    const low = frequency(audio.subarray(RATE * 0.1, RATE * 0.45));
    const high = frequency(audio.subarray(RATE * 0.6, RATE * 0.95));
    console.log(`[chip-dub] ${name} siren ${low.toFixed(1)} Hz, octave up ${high.toFixed(1)} Hz`);
    expect(low / 415.3).toBeCloseTo(1, 1);
    expect(high / 830.6).toBeCloseTo(1, 1);
  });
});
