import { describe, it, expect } from 'vitest';
import { TB303_MACHINE as TB303 } from '../tb303';
import { lemusValues, lemusWithValue } from '../lemusMachines';
import { HAMMER, SLIDE, RATE, BLOCK, cents, checkEveryControl, checkPresets, checkTable, lemusRig, peak, rmsDb, same, testProgram, type Values } from './lemusMachineRig';

const make = lemusRig(TB303);
const open: Values = { cutoff: 8, resonance: 0, env_mod: 0, decay: 10 };

describe('lemus TB-303 without its ROM', () => {
  it('has the table the wasm has', () => checkTable(TB303));

  it('plays in tune', async () => {
    for (const note of [24, 33, 36, 45, 48, 60, 72]) {
      const u = await make(open);
      u.on(note); u.render(0.1);
      const off = cents(u.render(0.5), note);
      console.log(`[MEASURED] TB-303 note ${note}: ${off.toFixed(1)} cents`);
      expect(Math.abs(off), `note ${note}`).toBeLessThan(10);
    }
  });

  it('accents from velocity 100', async () => {
    const level = async (velocity: number) => { const u = await make({ accent: 8 }); u.on(36, 0, velocity); return u.render(0.2); };
    expect(same(await level(20), await level(99)), 'velocity is nothing else').toBe(true);
    expect(rmsDb(await level(100)) - rmsDb(await level(99))).toBeGreaterThan(1.5);
  });

  it('slides into the next note, and hammers without a glide; neither strikes again', async () => {
    const heard: Record<string, number> = {};
    for (const [name, mode] of [['new', 0], ['slide', SLIDE], ['hammer', HAMMER]] as const) {
      const u = await make(open);
      u.on(36); u.render(0.2);
      u.on(48, mode); u.render(0.01);
      heard[name] = Math.abs(cents(u.render(0.07), 48));
      u.off(36); u.render(0.05);
      expect(u.gate(), `${name}: the late end of the first note changes nothing`).toBe(true);
      expect(Math.abs(cents(u.render(0.4), 48)), `${name} arrives`).toBeLessThan(10);
      u.off(48); u.render(0.01);
      expect(u.gate()).toBe(false);
    }
    expect(heard.slide).toBeGreaterThan(heard.hammer + 10);

    const strike = async (mode: number) => { const u = await make({ decay: 0, env_mod: 8, cutoff: 3 }); u.on(36); u.render(0.8); u.on(36, mode); return rmsDb(u.render(0.05)); };
    expect(await strike(0) - await strike(HAMMER)).toBeGreaterThan(3);
  });

  it('ends a tied note once, at its own end', async () => {
    const u = await make();
    u.on(36); u.render(0.1);
    u.on(36, SLIDE); u.off(36); u.render(0.1);
    expect(u.gate()).toBe(true);
    u.off(36); u.render(0.1);
    expect(u.gate()).toBe(false);
  });

  it('strikes again when a note ends and the next starts at the same instant', async () => {
    const u = await make({ decay: 0, env_mod: 8, cutoff: 3 });
    u.render(0.1);
    u.on(36);
    const first = rmsDb(u.render(0.05));
    u.render(0.8);
    u.off(36); u.on(36);
    expect(Math.abs(rmsDb(u.render(0.05)) - first)).toBeLessThan(2.5);
  });

  it('bends with the tracker', async () => {
    const u = await make(open);
    u.on(36); u.m._lemus_bend(5); u.render(0.1);
    expect(Math.abs(cents(u.render(0.4), 41))).toBeLessThan(10);
  });

  it('falls silent, and is off with Volume all the way down', async () => {
    const u = await make();
    u.on(36); u.render(0.3);
    u.m._lemus_all_notes_off(); u.render(1);
    expect(peak(u.render(0.2))).toBeLessThan(1e-4);
    u.set({ volume: 0 }); u.on(36);
    expect(peak(u.render(0.3))).toBe(0);
    u.set({ volume: 7 }); u.on(36);
    expect(peak(u.render(0.3))).toBeGreaterThan(0.01);
  });

  it('hears every control that needs no ROM, and only those', async () => {
    await checkEveryControl(TB303, { resonance: 6, env_mod: 6, accent: 6 }, (u) => {
      const parts = [u.render(0.02)];
      u.on(36, 0, 127); parts.push(u.render(0.15)); u.on(48, SLIDE); parts.push(u.render(0.15)); u.off(48); parts.push(u.render(0.05));
      return Float32Array.from(parts.flatMap((x) => [...x]));
    });
  }, 120000);

  it('turns the trimmers with the unit', async () => {
    const at = (key: string) => TB303.params.findIndex((p) => p.key === key);
    const values = lemusWithValue(TB303, lemusValues(TB303), at('unit'), 1);
    expect([values[at('unit')], values[at('tm3')], values[at('full_cutoff')]]).toEqual([1, 8.35, 1939]);
    expect(lemusWithValue(TB303, values, at('unit'), 0)).toEqual(lemusValues(TB303));
  });

  it('has presets of its own', () => checkPresets(TB303, 'LemusTB303', [[36, 1, 0], [36, 0, 0], [48, 0, 1], [39, 1, 0], null, [41, 0, 1], [36, 1, 0], [43, 0, 0]]), 120000);

  it('keeps its patterns without the ROM', async () => {
    const u = await make(), blank = u.save();
    expect(blank.length).toBe(1536);
    const patterns = blank.map((v, i) => (i % 7 === 0 ? 0x31 : v));
    expect(u.load(patterns)).toBe(0);
    u.render(0.2);
    expect(u.save()).toEqual(patterns);
  });
});

describe('lemus TB-303 with a program in its CPU', () => {
  /** Gates that rise in two seconds: the test program opens the gate on every tempo clock, 24 to a quarter */
  const clocks = async (values: Values, song?: [number, number]) => {
    const u = await make(values);
    expect(u.rom(testProgram('tb303'))).toBe(0);
    if (song) u.m._lemus_transport(...song);
    let n = 0, before = false;
    for (let i = 0; i < (2 * RATE) / BLOCK; i++) { u.render(BLOCK / RATE); const now = u.gate(); if (now && !before) n++; before = now; }
    return n;
  };
  it('runs on its own Tempo, or on the song when synced', async () => {
    const slow = await clocks({ run: 1, tempo: 0 });
    expect(slow).toBeGreaterThanOrEqual(30); // 40 BPM: 32
    expect(slow).toBeLessThanOrEqual(33);
    const song = await clocks({ sync: 1 }, [120, 1]);
    expect(song).toBeGreaterThanOrEqual(94); // 120 BPM: 96
    expect(song).toBeLessThanOrEqual(97);
    expect(await clocks({ sync: 1 }, [120, 0])).toBe(0);
  });

  it('gives a note of the tracker the voice', async () => {
    const u = await make({ ...open, run: 1 });
    u.rom(testProgram('tb303'));
    u.on(45); u.render(0.1);
    expect(Math.abs(cents(u.render(0.4), 45))).toBeLessThan(10);
  });
});
