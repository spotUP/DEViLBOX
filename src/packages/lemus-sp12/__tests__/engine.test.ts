/**
 * Lemus SP-12: the table is the wasm's, every control is heard, every sound of the unit plays from its ROMs, louder with the
 * velocity, and the unit is silent without them. The recordings are noise made here.
 * Inventory: thoughts/shared/research/lemus-sp12-parameter-audit-2026-12-30.md
 */
import { describe, expect, it } from 'vitest';
import { checkEveryControl, checkTable, lemusRig, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { checkLiveCost, checkLivePresets, withRoms } from '../../lemus-shared/__tests__/liveChecks';
import { SP12 } from '../machine';
import { TEST_SAMPLES } from './testSamples';

const BASS = 36, SOUNDS = Array.from({ length: 24 }, (_, i) => 35 + i);
/** One sound of each output */
const EIGHT = [41, 43, 36, 38, 39, 56, 42, 49];
const live = withRoms(SP12, TEST_SAMPLES);

describe('lemus SP-12', () => {
  it('has the table the wasm has', () => checkTable(SP12));

  it('hears every control, and none that waits for the program', () => checkEveryControl(SP12, {}, (u) => {
    const parts: number[] = [];
    for (const note of EIGHT) { u.on(note, 0, 100); parts.push(...u.render(0.1)); }
    return Float32Array.from(parts);
  }, {}, live), 300_000);

  it('has presets as loud as Default, each its own sound', () => checkLivePresets(SP12, 'LemusSP12', live, EIGHT, BASS, { quieter: true, velocity: 110 }), 300_000);

  it('plays each of its 24 sounds, louder with the velocity', async () => {
    const heard: Float32Array[] = [];
    for (const note of SOUNDS) {
      const levels: number[] = [];
      for (const velocity of [70, 127]) {
        const u = await live();
        u.render(0.05);
        u.on(note, 0, velocity);
        const x = u.render(0.12);
        levels.push(rmsDb(x));
        if (velocity === 127) heard.push(x);
      }
      expect(levels[0], `${note} sounds`).toBeGreaterThan(-75);
      expect(levels[1] - levels[0], String(note)).toBeGreaterThan(6);
    }
    heard.forEach((a, i) => heard.slice(i + 1).forEach((b, k) => expect(rmsDb(a.map((v, at) => v - b[at])) - rmsDb(a), `${SOUNDS[i]} and ${SOUNDS[i + 1 + k]}`).toBeGreaterThan(-20)));
  }, 240_000);

  it('is silent without a sound ROM, and when switched off', async () => {
    const bare = await lemusRig(SP12)(), without = await withRoms(SP12, TEST_SAMPLES.slice(1))(), off = await live({ power: 0 } as Values);
    for (const u of [bare, without, off]) {
      u.render(0.02);
      u.on(BASS, 0, 110);
      expect(peak(u.render(0.2))).toBe(0);
    }
  }, 60_000);

  it('runs live for a small part of real time', () => checkLiveCost(SP12, live, EIGHT), 120_000);
});
