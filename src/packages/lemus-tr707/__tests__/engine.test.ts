/**
 * Lemus TR-707: the table is the wasm's, every control is heard, every drum plays from its own ROM at the loudness of its
 * velocity, and the unit is silent without them. The recordings are noise made here.
 * Inventory: thoughts/shared/research/lemus-tr707-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkEveryControl, checkTable, lemusRig, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { checkLiveCost, checkLivePresets, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { TR707 } from '../machine';
import { TEST_SAMPLES } from './testSamples';

const BD = 36, CH = 42, OH = 46;
/** Every drum: the two kicks and snares, toms, the shared channels, hats, cymbals */
const NOTES = [35, 36, 38, 40, 43, 47, 50, 37, 56, 39, 54, 42, 46, 49, 51];
const live = withRoms(TR707, TEST_SAMPLES);

describe('lemus TR-707', () => {
  it('has the table the wasm has', () => checkTable(TR707));

  it('hears every control, and none that waits for the ROM', () => checkEveryControl(TR707, {}, (u) => {
    const parts: number[] = [];
    for (const note of NOTES) { u.on(note, 0, 90); parts.push(...u.render(0.08)); }
    return Float32Array.from(parts);
  }, {}, live), 300_000);

  it('has presets as loud as Default, each its own sound', () => checkLivePresets(TR707, 'LemusTR707', live, NOTES, BD), 300_000);

  it('plays every drum, louder with the velocity', async () => {
    for (const note of NOTES) {
      const levels: number[] = [];
      for (const velocity of [30, 80, 127]) {
        const u = await live();
        u.on(note, 0, velocity);
        levels.push(rmsDb(u.render(0.2)));
      }
      expect(levels[0], `${note} sounds`).toBeGreaterThan(-60);
      expect(levels[1] - levels[0], String(note)).toBeGreaterThan(3);
      expect(levels[2] - levels[1], String(note)).toBeGreaterThan(1);
    }
  }, 120_000);

  it('plays a drum whose ROM is there without the others, and nothing without any', async () => {
    const bare = await lemusRig(TR707)(), cymbal = await withRoms(TR707, TEST_SAMPLES.filter(([index]) => index === 3))();
    for (const note of NOTES) {
      bare.on(note, 0, 110);
      expect(peak(bare.render(0.3)), String(note)).toBeLessThan(0.02);
    }
    cymbal.on(49, 0, 110);
    expect(peak(cymbal.render(0.3))).toBeGreaterThan(0.05);
  }, 60_000);

  it('cuts the open hat with the closed one', async () => {
    const tail = async (then?: number) => {
      const u = await live();
      u.on(OH, 0, 100);
      u.render(0.08);
      if (then !== undefined) u.on(then, 0, 100);
      u.render(0.12);
      return rmsDb(u.render(0.05));
    };
    expect(await tail() - await tail(CH)).toBeGreaterThan(6);
  }, 60_000);

  it('is silent with a cable in, and when switched off', async () => {
    for (const values of [{ plug_bd: 1 }, { power: 0 }] as Values[]) {
      const u = await live(values);
      u.render(0.02);
      u.on(BD, 0, 110);
      expect(peak(u.render(0.2)), JSON.stringify(values)).toBeLessThan(2e-3); // the mixer leaks a little past the jack
    }
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(TR707, live, NOTES), 120_000);
});
