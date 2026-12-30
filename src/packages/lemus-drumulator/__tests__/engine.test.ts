/**
 * Lemus Drumulator: the table is the wasm's, every control is heard, every drum plays from its own ROM at the loudness of its
 * velocity, and the unit is silent without them, but for its metronome. The recordings are noise made here.
 * Inventory: thoughts/shared/research/lemus-drumulator-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkEveryControl, checkTable, lemusRig, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { checkLiveCost, checkLivePresets, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { DRUMULATOR } from '../machine';
import { TEST_SAMPLES } from './testSamples';

const BASS = 36, SNARE = 38, CLICK = 60;
/** Every sound of the note table: bass, rim, snare, claps, toms, hats, cymbal, cowbell, clave */
const DRUMS = [36, 37, 38, 39, 41, 45, 48, 42, 46, 49, 56, 59];
const live = withRoms(DRUMULATOR, TEST_SAMPLES);

describe('lemus Drumulator', () => {
  it('has the table the wasm has', () => checkTable(DRUMULATOR));

  it('hears every control, and none that waits for the ROM', () => checkEveryControl(DRUMULATOR, {}, (u) => {
    const parts: number[] = [];
    for (const note of [...DRUMS, CLICK]) { u.on(note, 0, 90); parts.push(...u.render(0.08)); }
    return Float32Array.from(parts);
  }, {}, live), 300_000);

  it('has presets as loud as Default, each its own sound', () => checkLivePresets(DRUMULATOR, 'LemusDrumulator', live, [48, 41, 45, CLICK], BASS), 300_000);

  it('plays every drum, louder with the velocity, and none under velocity 8', async () => {
    for (const note of DRUMS) {
      const levels: number[] = [];
      for (const velocity of [7, 40, 80, 127]) {
        const u = await live();
        u.render(0.05);
        u.on(note, 0, velocity);
        levels.push(rmsDb(u.render(0.1)));
      }
      const [silent, soft, plain, loud] = levels;
      expect(silent, `${note} at 7`).toBeLessThan(-90);
      expect(soft, `${note} sounds`).toBeGreaterThan(-60);
      // Fifteen steps of 2.31 dB: velocity 40 is step 5, 80 step 10, 127 step 15
      expect(plain - soft, String(note)).toBeCloseTo(11.55, 0);
      expect(loud - plain, String(note)).toBeCloseTo(11.55, 0);
    }
  }, 120_000);

  it('plays a drum whose ROM is there without the others, and without any only the metronome', async () => {
    const bare = await lemusRig(DRUMULATOR)(), ride = await withRoms(DRUMULATOR, TEST_SAMPLES.slice(0, 1))();
    for (const note of DRUMS) {
      bare.on(note, 0, 110);
      expect(peak(bare.render(0.3)), String(note)).toBeLessThan(1e-3);
    }
    bare.on(CLICK, 0, 110);
    const click = bare.render(0.3);
    expect(peak(click)).toBeGreaterThan(0.01);
    expect(peak(click.slice(4800)), 'the click ends').toBeLessThan(1e-3);
    ride.on(49, 0, 110);
    expect(peak(ride.render(0.3))).toBeGreaterThan(0.02);
    ride.on(SNARE, 0, 110);
    ride.render(1.5);
    expect(peak(ride.render(0.1))).toBeLessThan(1e-3);
  }, 60_000);

  it('cuts the open hat with the closed one: they share a channel', async () => {
    const tail = async (then?: number) => {
      const u = await live();
      u.on(46, 0, 100);
      u.render(0.05);
      if (then !== undefined) u.on(then, 0, 100);
      u.render(0.13);
      return rmsDb(u.render(0.05));
    };
    expect(await tail() - await tail(42)).toBeGreaterThan(6);
  }, 60_000);

  it('is silent when switched off', async () => {
    const u = await live({ power: 0 } as Values);
    u.render(0.02);
    u.on(BASS, 0, 110);
    expect(peak(u.render(0.2))).toBe(0);
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(DRUMULATOR, live, [...DRUMS, CLICK]), 120_000);
});
