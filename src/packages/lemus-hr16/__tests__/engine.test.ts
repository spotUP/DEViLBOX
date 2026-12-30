/**
 * Lemus HR-16 (and the HR-16:B, the same module): the table is the wasm's, every control is heard, notes play the drums louder with
 * the velocity, the display and the lamps are the program's, and the song keeps the unit's memory. The program is one of our own
 * (lemus-wasm/tools/test-programs.json: a sound for every note, key and pad, tuned by the slider), the recordings are noise made here.
 * Inventory: thoughts/shared/research/lemus-hr16-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkTable, lemusRig, peak, rmsDb, testProgram } from '@/engine/lemus/__tests__/lemusMachineRig';
import type { Roms } from '../../lemus-shared/__tests__/drumRig';
import { checkLiveCost, lcdOf, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { HR16, HR16B } from '../machine';

const SOUND = 524288, BLOCK = 4096;
let x = 1;
const random = (): number => {
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  return (((x >>> 8) & 0xffff) / 0xffff) * 2 - 1;
};
/** 128 sounds that die away, each ended as the chip wants it: three times 80h */
const sounds = (): Uint8Array => {
  const rom = new Uint8Array(SOUND).fill(0x80);
  for (let i = 0; i < SOUND; i++) if (i % BLOCK < BLOCK - 6) rom[i] = Math.round(127 * random() * (1 - (i % BLOCK) / BLOCK)) & 0xff;
  for (let i = 0; i < SOUND; i++) if (rom[i] === 0x80 && i % BLOCK < BLOCK - 6) rom[i] = 0x81;
  return rom;
};
const font = Uint8Array.from({ length: 4096 }, (_, i) => (i >> 4) & 0x1f);
const ROMS: Roms = [[0, testProgram('hr16', 32768)], [1, sounds()], [2, sounds()], [3, font]];
const DRUMS = [36, 37, 38, 39, 41, 42, 43, 44, 45, 46, 48, 49, 51, 54, 56, 60];
const live = withRoms(HR16, ROMS);
const at = (key: string): number => HR16.params.findIndex((p) => p.key === key);
const apart = (a: Float32Array, b: Float32Array): number => rmsDb(a.map((v, i) => v - b[i])) - rmsDb(a);

describe('lemus HR-16', () => {
  it('has the table the wasm has, and the HR-16:B the same', async () => {
    await checkTable(HR16);
    expect(HR16B.params).toBe(HR16.params);
    expect(HR16B.module).toBe(HR16.id);
  });

  it('plays the 16 drums from notes, louder with the velocity, each its own sound', async () => {
    const heard: Float32Array[] = [];
    for (const note of DRUMS) {
      const parts = await Promise.all([40, 127].map(async (velocity) => { const u = await live(); u.on(note, 0, velocity); return u.render(0.1); }));
      expect(rmsDb(parts[1]) - rmsDb(parts[0]), String(note)).toBeGreaterThan(10);
      heard.push(parts[1]);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 240_000);

  it('hears every key and every pad, each its own', async () => {
    const heard: Float32Array[] = [], u = await live();
    u.render(0.3); // the program starts
    for (const p of HR16.params.filter((q) => q.button)) {
      u.set({ [p.key]: 1 });
      heard.push(u.render(0.1));
      u.set({ [p.key]: 0 });
      u.render(0.1);
      expect(peak(heard.at(-1)!), p.key).toBeGreaterThan(0.001);
    }
    expect(heard).toHaveLength(48);
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b) => expect(apart(a, b)).toBeGreaterThan(-20)));
  }, 120_000);

  it('hears Volume, the data slider, the song\'s clock and Power', async () => {
    const u = await live(), strike = (): Float32Array => { u.render(0.2); u.on(36, 0, 110); return u.render(0.1); };
    const plain = strike();
    u.set({ volume: 4 });
    expect(rmsDb(strike()) - rmsDb(plain)).toBeCloseTo(-6.02, 1);
    u.set({ volume: 8 });
    u.set({ slider: 9 });
    u.render(0.3);
    expect(apart(plain, strike())).toBeGreaterThan(-20);
    u.render(1);
    u.m._lemus_transport(125, 1);
    expect(peak(u.render(0.3)), 'without sync').toBe(0);
    u.m._lemus_transport(125, 0);
    u.set({ sync: 1 });
    u.m._lemus_transport(125, 1); // a unit that joins later waits for the next bar
    expect(peak(u.render(0.3)), 'with sync').toBeGreaterThan(0.001);
    u.m._lemus_transport(125, 0);
    u.set({ power: 0 });
    expect(peak(strike())).toBe(0);
    u.set({ power: 1 });
    u.render(0.3);
    expect(peak(strike())).toBeGreaterThan(0.001);
  }, 60_000);

  it('sends the dots of the display and the lamps', async () => {
    const u = await live();
    u.render(0.1);
    const lcd = lcdOf(u);
    expect(lcd.length).toBe(66);
    expect(lcd[0]).toBe(1);
    const row = 'T'.charCodeAt(0) & 0x1f; // every row of the test character
    expect(lcd[1]).toBe(((row * 32 + row) * 32 + row) * 32 + row);
    u.set({ key_play: 1 });
    u.render(0.1);
    expect(u.m._lemus_lamps() & 2, 'PLAY').toBe(2);
    u.set({ power: 0 });
    u.render(0.1);
    expect([u.m._lemus_lamps(), lcdOf(u)[0]]).toEqual([0, 0]);
  }, 60_000);

  it('gives the song its memory and takes it back', async () => {
    const u = await live();
    u.render(0.1);
    u.set({ pad_snare: 1 });
    u.render(1.5);
    const memory = u.save();
    expect(memory.length).toBe(32768);
    expect(memory[1]).toBe(5 * 8 + 1); // the test program notes the last key
    memory[2] = 0x77;
    const other = await live();
    other.load(memory);
    other.render(0.1);
    expect([...other.save().slice(1, 3)]).toEqual([41, 0x77]);
  }, 60_000);

  it('is silent while a ROM is missing', async () => {
    for (const u of [await lemusRig(HR16)(), await withRoms(HR16, ROMS.slice(1))(), await withRoms(HR16, [ROMS[0], ROMS[1], ROMS[3]])()]) {
      u.on(36, 0, 110);
      expect(peak(u.render(0.2))).toBe(0);
    }
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(HR16, live, DRUMS), 120_000);

  it.each([['volume', 7], ['slider', 71]])('%s has its controller', (key, cc) => expect(HR16.params[at(key)].cc).toBe(cc));
});
