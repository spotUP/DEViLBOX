/**
 * Lemus RY30: the table is the wasm's, every control is heard, notes play the drums louder with the velocity, the display and the
 * lamps are the program's, and the song keeps the unit's memory. The program is one of our own
 * (lemus-wasm/tools/test-programs.json: a sound for every note, key and pad, tuned by the data slider and the wheel), the recordings
 * are noise made here. Inventory: thoughts/shared/research/lemus-ry30-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkTable, lemusRig, peak, rmsDb, testProgram } from '@/engine/lemus/__tests__/lemusMachineRig';
import type { Roms } from '../../lemus-shared/__tests__/drumRig';
import { checkLiveCost, lcdOf, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { RY30 } from '../machine';

const WAVE = 1048576, WORDS = 4096, LENGTH = 0xd00;
let x = 1;
const random = (): number => {
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return (((x >>> 8) & 0xffff) / 0xffff) * 2 - 1;
};
/** 128 sounds of 16-bit words that die away */
const waves = (): Uint8Array => {
  const rom = new Uint8Array(WAVE);
  for (let w = 0; w < WAVE / 2; w++) {
    const i = w % WORDS, v = i < LENGTH ? Math.round(32000 * random() * (1 - i / LENGTH)) & 0xffff : 0;
    rom[2 * w] = v >> 8; rom[2 * w + 1] = v & 0xff;
  }
  return rom;
};
const font = Uint8Array.from({ length: 4096 }, (_, i) => (i >> 4) & 0x1f);
/** The program's last 512 bytes, with the vector the CPU starts at */
const ROMS: Roms = [[0, testProgram('ry30', 131072, 131072 - 512)], [1, waves()], [2, waves()], [3, font]];
/** One note a pad, A to L */
const DRUMS = [50, 48, 45, 46, 51, 37, 36, 38, 41, 42, 49, 39];
const HISS = -75; // dBFS: the outputs' own noise is under it
const live = withRoms(RY30, ROMS);
const apart = (a: Float32Array, b: Float32Array): number => rmsDb(a.map((v, i) => v - b[i])) - rmsDb(a);

describe('lemus RY30', () => {
  it('has the table the wasm has', () => checkTable(RY30));

  it('strikes the 12 pads from notes, louder with the velocity, each its own sound', async () => {
    const heard: Float32Array[] = [];
    for (const note of DRUMS) {
      const parts = await Promise.all([40, 127].map(async (velocity) => { const u = await live(); u.on(note, 0, velocity); return u.render(0.1); }));
      expect(rmsDb(parts[1]) - rmsDb(parts[0]), String(note)).toBeGreaterThan(10);
      heard.push(parts[1]);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 240_000);

  it('hands every other note to the unit', async () => {
    const heard: Float32Array[] = [];
    for (const note of [0, 1, 34, 60, 95]) {
      const u = await live();
      u.on(note, 0, 110);
      heard.push(u.render(0.1));
      expect(rmsDb(heard.at(-1)!), String(note)).toBeGreaterThan(HISS + 20);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 60_000);

  it('hears every key, every pad and the foot switch, each its own', async () => {
    const heard: Float32Array[] = [], u = await live();
    u.render(0.3); // the program starts
    for (const p of RY30.params.filter((q) => q.button)) {
      u.set({ [p.key]: 1 });
      heard.push(u.render(0.1));
      u.set({ [p.key]: 0 });
      u.render(0.1);
      expect(rmsDb(heard.at(-1)!), p.key).toBeGreaterThan(HISS + 20);
    }
    expect(heard).toHaveLength(46);
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 120_000);

  it('hears the sliders, the wheel, the selector, the song\'s clock and Power', async () => {
    const strike = async (values: Record<string, number>): Promise<Float32Array> => {
      const u = await live(values);
      u.render(0.2); u.on(36, 0, 110);
      return u.render(0.1);
    };
    const plain = await strike({});
    expect(apart(plain, await strike({})), 'the same settings sound the same').toBeLessThan(-60);
    expect(rmsDb(await strike({ volume: 4 })) - rmsDb(plain)).toBeLessThan(-3);
    for (const values of [{ data: 9 }, { wheel: 4 }, { selector: 1 }, { selector: 4 }] as Array<Record<string, number>>) expect(apart(plain, await strike(values)), JSON.stringify(values)).toBeGreaterThan(-20);
    expect(peak(await strike({ power: 0 }))).toBe(0);
    const u = await live();
    u.m._lemus_transport(125, 1);
    expect(rmsDb(u.render(0.3)), 'without sync').toBeLessThan(HISS);
    u.m._lemus_transport(125, 0);
    u.set({ sync: 1 });
    u.m._lemus_transport(125, 1); // a unit that joins later waits for the next bar
    expect(rmsDb(u.render(0.3)), 'with sync').toBeGreaterThan(HISS + 20);
    u.m._lemus_transport(125, 0);
    u.set({ power: 0 });
    u.render(0.1);
    u.set({ power: 1 });
    u.render(0.3); u.on(36, 0, 110);
    expect(rmsDb(u.render(0.1)), 'on again').toBeGreaterThan(HISS + 20);
  }, 60_000);

  it('sends the dots of the display and the lamps', async () => {
    const u = await live();
    u.render(0.1);
    const lcd = lcdOf(u);
    expect(lcd.length).toBe(98);
    expect(lcd[0]).toBe(1);
    const row = 'T'.charCodeAt(0) & 0x1f; // every row of the test character
    expect(lcd[1]).toBe(((row * 32 + row) * 32 + row) * 32 + row);
    u.set({ key_start: 1 });
    u.render(0.1);
    expect(u.m._lemus_lamps() & 3).toBe(3);
    u.set({ power: 0 });
    u.render(0.1);
    expect([u.m._lemus_lamps(), lcdOf(u)[0]]).toEqual([0, 0]);
  }, 60_000);

  it('gives the song its memory and takes it back', async () => {
    const u = await live(), NOTED = 0x900; // the test program notes the last key there
    u.render(0.1);
    u.set({ key_clear: 1 });
    u.render(1.5);
    const memory = u.save();
    expect(memory.length).toBe(32768);
    expect(memory[NOTED]).toBe(5 * 8 + 6);
    memory[NOTED + 1] = 0x77;
    const other = await live();
    other.load(memory);
    other.render(0.1);
    expect([...other.save().slice(NOTED, NOTED + 2)]).toEqual([46, 0x77]);
  }, 60_000);

  it('is silent while a ROM is missing', async () => {
    for (const u of [await lemusRig(RY30)(), await withRoms(RY30, ROMS.slice(1))(), await withRoms(RY30, [ROMS[0], ROMS[1], ROMS[3]])()]) {
      u.on(36, 0, 110);
      expect(peak(u.render(0.2))).toBe(0);
    }
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(RY30, live, DRUMS), 120_000);
});
