/**
 * Lemus R-100: the table is the wasm's, every control is heard, notes play the drums louder with the velocity, the kits are three
 * ROMs, the display and the lamps are the program's, and the song keeps the unit's memory. The program is one of our own
 * (lemus-wasm/tools/test-programs.json: a sound for every note, key and pad), the recordings are noise made here.
 * Inventory: thoughts/shared/research/lemus-r100-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkTable, lemusRig, peak, rmsDb, testProgram } from '@/engine/lemus/__tests__/lemusMachineRig';
import type { Roms } from '../../lemus-shared/__tests__/drumRig';
import { checkLiveCost, lcdOf, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { R100 } from '../machine';

const SOUNDS = 524288, WORDS = 1024;
let x = 1;
const random = (): number => {
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return (((x >>> 8) & 0xffff) / 0xffff) * 2 - 1;
};
/** 256 sounds of 16-bit words that die away */
const sounds = (): Uint8Array => {
  const rom = new Uint8Array(SOUNDS);
  for (let w = 0; w < SOUNDS / 2; w++) {
    const v = Math.round(32000 * random() * (1 - (w % WORDS) / WORDS)) & 0xffff;
    rom[2 * w] = v & 0xff; rom[2 * w + 1] = v >> 8;
  }
  return rom;
};
const font = Uint8Array.from({ length: 4096 }, (_, i) => (i >> 4) & 0x1f);
/** The program's last 512 bytes, with the vector the CPU starts at */
const PROGRAM = testProgram('r100', 32768, 32768 - 512);
const ROMS: Roms = [[0, new Uint8Array(32768)], [1, PROGRAM], [2, sounds()], [3, font], [4, sounds()], [5, sounds()]];
/** One note a drum of the app's map that has a sound of its own */
const DRUMS = [35, 36, 37, 38, 39, 40, 41, 42, 46, 47, 48, 49, 51, 52, 53, 55];
const TICK = 99;
const HISS = -75; // dBFS: the outputs' own noise is under it
const live = withRoms(R100, ROMS);
const apart = (a: Float32Array, b: Float32Array): number => rmsDb(a.map((v, i) => v - b[i])) - rmsDb(a);

describe('lemus R-100', () => {
  it('has the table the wasm has', () => checkTable(R100));

  it('plays the drums from notes, louder with the velocity, each its own sound', async () => {
    const heard: Float32Array[] = [];
    for (const note of DRUMS) {
      const parts = await Promise.all([40, 127].map(async (velocity) => { const u = await live(); u.on(note, 0, velocity); return u.render(0.1); }));
      // The test program hands the velocity on as it is, so the level follows it
      expect(Math.abs(rmsDb(parts[1]) - rmsDb(parts[0]) - 20 * Math.log10(127 / 40)), String(note)).toBeLessThan(0.5);
      heard.push(parts[1]);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 240_000);

  it('hands every other note to the unit', async () => {
    const heard: Float32Array[] = [];
    for (const note of [0, 1, 34, 60, 91]) {
      const u = await live();
      u.on(note, 0, 110);
      heard.push(u.render(0.1));
      expect(rmsDb(heard.at(-1)!), String(note)).toBeGreaterThan(HISS + 20);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 60_000);

  it('hears every key, and every pad, each its own', async () => {
    const heard: Float32Array[] = [], u = await live();
    u.render(0.3); // the program starts
    for (const p of R100.params.filter((q) => q.button)) {
      u.set({ [p.key]: 1 });
      heard.push(u.render(0.1));
      u.set({ [p.key]: 0 });
      u.render(0.1);
      expect(rmsDb(heard.at(-1)!), p.key).toBeGreaterThan(HISS + 20);
    }
    expect(heard).toHaveLength(45);
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 120_000);

  it('hears the knobs, the kits, the song\'s clock and Power', async () => {
    const strike = async (values: Record<string, number>, roms = ROMS): Promise<Float32Array> => {
      const u = await withRoms(R100, roms)(values);
      u.render(0.2); u.on(36, 0, 110);
      return u.render(0.1);
    };
    const plain = await strike({});
    expect(apart(plain, await strike({})), 'the same settings sound the same').toBeLessThan(-60);
    expect(rmsDb(await strike({ volume: 4 })) - rmsDb(plain)).toBeLessThan(-3);
    const kits = [plain, await strike({ kit: 1 }), await strike({ kit: 2 })];
    kits.forEach((a, i) => kits.slice(i + 1).forEach((b) => expect(apart(a, b), `kit ${i}`).toBeGreaterThan(-20)));
    expect(apart(plain, await strike({ kit: 1 }, ROMS.slice(0, 4))), 'a kit that is not there plays as the stock one').toBeLessThan(-60);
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

  it('clicks from the metronome until a cable takes the click away', async () => {
    // The test program beats the metronome for this note, as the unit's does on a beat (the latch at 4300h, bit 5)
    const click = async (values: Record<string, number>): Promise<number> => {
      const u = await live(values);
      u.render(0.2);
      u.m._lemus_note_on(TICK, 1);
      return rmsDb(u.render(0.1));
    };
    const plain = await click({});
    expect(plain).toBeGreaterThan(HISS + 10);
    expect(await click({ metronome: 0 })).toBeLessThan(plain - 6);
    expect(await click({ cable: 1 })).toBeLessThan(plain - 6);
  }, 60_000);

  it('sends the dots of the display and the lamps', async () => {
    const u = await live();
    u.render(0.1);
    const lcd = lcdOf(u);
    expect(lcd.length).toBe(65);
    expect(lcd[0]).toBe(1);
    const row = 'T'.charCodeAt(0) & 0x1f; // every row of the test character
    expect(lcd[1]).toBe(((row * 32 + row) * 32 + row) * 32 + row);
    u.set({ key_start: 1 });
    u.render(0.1);
    expect(u.m._lemus_lamps() & 0xff).toBe(0xff);
    u.set({ power: 0 });
    u.render(0.1);
    expect([u.m._lemus_lamps(), lcdOf(u)[0]]).toEqual([0, 0]);
  }, 60_000);

  it('gives the song its memory and takes it back', async () => {
    const u = await live(), NOTED = 0x900; // the test program notes the last key there
    u.render(0.1);
    u.set({ key_erase: 1 });
    u.render(1.5);
    const memory = u.save();
    expect(memory.length).toBe(16384);
    expect(memory[NOTED]).toBe(6 * 8 + 5);
    memory[NOTED + 1] = 0x77;
    const other = await live();
    other.load(memory);
    other.render(0.1);
    expect([...other.save().slice(NOTED, NOTED + 2)]).toEqual([53, 0x77]);
  }, 60_000);

  it('is silent while a ROM is missing', async () => {
    for (const u of [await lemusRig(R100)(), await withRoms(R100, ROMS.slice(1))(), await withRoms(R100, [ROMS[0], ROMS[1], ROMS[3]])()]) {
      u.on(36, 0, 110);
      expect(peak(u.render(0.2))).toBe(0);
    }
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(R100, live, DRUMS), 120_000);
});
