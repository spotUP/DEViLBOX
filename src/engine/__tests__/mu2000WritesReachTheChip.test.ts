/**
 * MU2000 notes never reached the SWP30: the wrapper sent every register write to the chip's logging catch-all, no
 * frame was ever run, and the driver's register table did not match the chip. These tests drive the shipped
 * public/mame/MAMEChips.wasm: written registers read back, and a sine supplied as wave ROM comes out at its pitch.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const RATE = 48000;
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000 }),
  noteToMidi: () => 60,
  timeToSeconds: (n: string) => Number(n),
}));
import { MAMEEngine } from '@/engine/MAMEEngine';
import { MU2000Synth } from '@/engine/mu2000/MU2000Synth';
import { SWP30_SLOT, SWP30_WAVE_BANK, swp30Attenuation, type Swp30Sample } from '@/engine/mu2000/swp30Registers';

const PERIOD = 100;
/** Not at address 0, so a dropped address register is heard. The sine is 441 Hz at one sample per chip frame. */
const SINE: Swp30Sample = { address: 0x100, format: 0, start: 0, loop: PERIOD * 4, rootNote: 60 };

let engine: MAMEEngine;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(process.cwd(), 'public', url.replace(/^.*mame\//, 'mame/')))));
  engine = MAMEEngine.getInstance();
  await engine.init();
  const rom = new Int16Array(0x1000);
  for (let i = 0; i < PERIOD * 4 + 8; i++) rom[SINE.address * 2 + i] = Math.round(16000 * Math.sin((2 * Math.PI * i) / PERIOD));
  engine.setRom(SWP30_WAVE_BANK, new Uint8Array(rom.buffer));
});
afterAll(() => vi.unstubAllGlobals());

function newSynth() {
  const handle = engine.createInstance('swp30', 33868800);
  const synth = Object.create(MU2000Synth.prototype) as MU2000Synth;
  Object.assign(synth, {
    mameEngine: engine, handle, isInitialized: true, romLoaded: true, audioContext: { currentTime: 0, sampleRate: RATE },
    voices: Array.from({ length: 64 }, () => ({ note: 0, velocity: 0, channel: 0, active: false, startTime: 0 })),
  });
  synth.setSample(SINE);
  return { handle, synth };
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
function frequency(x: Float32Array): number {
  const ups: number[] = [];
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) ups.push(i - x[i] / (x[i] - x[i - 1]));
  return ((ups.length - 1) * RATE) / (ups[ups.length - 1] - ups[0]);
}

describe('MU2000 register writes reach the SWP30', () => {
  it('every channel register reads back what was written, on its own channel only', () => {
    const { handle } = newSynth();
    const slots = Object.values(SWP30_SLOT);
    const value = (channel: number, slot: number) => (channel * 0x101 + slot * 7 + 1) & 0x3fff;
    for (const channel of [0, 5, 63]) for (const slot of slots) engine.write16(handle, channel * 0x40 + slot, value(channel, slot));
    const wrong = [0, 5, 63].flatMap((channel) => slots
      .filter((slot) => engine.read16(handle, channel * 0x40 + slot) !== value(channel, slot))
      .map((slot) => `${channel}:${slot.toString(16)}`));
    expect(wrong).toEqual([]);
    expect(slots.map((slot) => engine.read16(handle, 0x40 + slot)).filter((v) => v !== 0)).toEqual([]);
  });

  it('a chip with no note is silent', () => {
    expect(peak(engine.render(newSynth().handle, 512).left)).toBe(0);
  });

  it('plays the sample at its pitch and level, on both sides, and an octave up doubles it', () => {
    const { handle, synth } = newSynth();
    synth.triggerAttack(60, undefined, 1);
    const { left, right } = engine.render(handle, 9600);
    expect(frequency(left)).toBeCloseTo(441, 0);
    expect(peak(left)).toBeCloseTo(16000 / 32768, 1);
    expect(right).toEqual(left);

    const high = newSynth();
    high.synth.triggerAttack(72, undefined, 1);
    expect(frequency(engine.render(high.handle, 9600).left)).toBeCloseTo(882, 0);
  });

  it('interpolates between samples without steps two octaves down', () => {
    const { handle, synth } = newSynth();
    synth.triggerAttack(36, undefined, 1);
    const x = engine.render(handle, 4800).left.slice(100);
    const smoothest = peak(x) * ((2 * Math.PI * 441) / 4 / RATE) ** 2;
    let bend = 0;
    for (let i = 2; i < x.length; i++) bend = Math.max(bend, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
    expect(bend).toBeLessThan(smoothest * 4);
  });

  it('a softer note is quieter and a released note ends', () => {
    const { handle, synth } = newSynth();
    synth.triggerAttack(60, undefined, 0.25);
    const soft = peak(engine.render(handle, 4800).left);
    expect(soft).toBeGreaterThan(0.1);
    expect(soft).toBeLessThan(0.14);
    synth.triggerRelease(60);
    const tail = engine.render(handle, 9600).left;
    expect(peak(tail.slice(0, 200))).toBeLessThan(0.14);
    expect(peak(tail.slice(-1000))).toBe(0);
  });

  it('a voice past the end of the ROM is silent instead of stopping the module', () => {
    const { handle, synth } = newSynth();
    synth.setSample({ ...SINE, address: 0x1ffffff });
    synth.triggerAttack(60, undefined, 1);
    expect(peak(engine.render(handle, 512).left)).toBe(0);
  });

  it('attenuation follows the 4.4 float of the chip', () => {
    expect([1, 0.75, 0.5, 0.25, 0].map(swp30Attenuation)).toEqual([0, 8, 16, 32, 0xff]);
  });
});

describe('16-bit writes to the Ensoniq VFX chip', () => {
  it('put the high byte first, as the chip reads it', () => {
    const handle = engine.createInstance('vfx', 16000000);
    engine.write16(handle, 10, 0x1234); // left volume, lower half of its 32-bit register
    expect([8, 9, 10, 11].map((offset) => engine.read(handle, offset))).toEqual([0, 0, 0x12, 0x34]);
  });
});
