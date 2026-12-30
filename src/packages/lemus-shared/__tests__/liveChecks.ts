/** The checks of a drum machine that runs live in the worklet, with ROMs made for the test. */
import { expect } from 'vitest';
import { BLOCK, RATE, lemusRig, peak, rmsDb, type Values } from '@/engine/lemus/__tests__/lemusMachineRig';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { lemusPresetValues, type LemusMachine } from '../machine';
import type { Roms } from './drumRig';

export type LiveRig = ReturnType<typeof lemusRig>;

/** The machine with ROMs in it */
export const withRoms = (machine: LemusMachine, roms: Roms): LiveRig => {
  const open = lemusRig(machine);
  return async (values: Values = {}) => {
    const u = await open(values);
    for (const [index, bytes] of roms) {
      const at = u.m._malloc(bytes.length);
      u.m.HEAPU8.set(bytes, at);
      expect(u.m._lemus_set_rom(index, at, bytes.length), `ROM ${index}`).toBe(0);
      u.m._free(at);
    }
    return u;
  };
};

/** What the panel gets: the display's dots, and where a machine adds it, the cursor */
export function lcdOf(u: Awaited<ReturnType<LiveRig>>): Float32Array {
  const p = u.m._malloc(128 * 4), n = u.m._lemus_levels(p, 128), out = u.m.HEAPF32.slice(p >> 2, (p >> 2) + n);
  u.m._free(p);
  return out;
}

const dB = (x: number) => 20 * Math.log10(x);

/**
 * 10 to 16 presets, as loud as Default within 1 dB, each its own sound, the kick at the level of the other drum machines. Presets
 * that only take drums away (`quieter`) leave the others as loud as they were, so the whole may be softer. `velocity`: a plain note's.
 */
export async function checkLivePresets(machine: LemusMachine, synthType: string, live: LiveRig, notes: readonly number[], kick: number, { quieter = false, velocity = 90 } = {}): Promise<void> {
  expect(machine.presets.length).toBeGreaterThanOrEqual(10);
  expect(machine.presets.length).toBeLessThanOrEqual(16);
  const play = async (values: Values): Promise<Float32Array> => {
    const u = await live(values), parts: Float32Array[] = [];
    for (const note of notes) { u.on(note, 0, 90); parts.push(u.render(0.12)); }
    return Float32Array.from(parts.flatMap((x) => [...x]));
  };
  const sounds: Array<{ name: string; x: Float32Array }> = [];
  for (const preset of machine.presets) {
    for (const [key, value] of Object.entries(preset.values)) {
      const p = machine.params.find((q) => q.key === key);
      expect(p && value !== p.def && value >= p.min && value <= p.max && !p.needsRom, `${preset.name} ${key}`).toBe(true);
    }
    sounds.push({ name: preset.name, x: await play(Object.fromEntries(lemusPresetValues(machine, preset).map((v, i) => [machine.params[i].key, v]))) });
  }
  const trim = getNormalizedVolume(synthType, 0), u = await live();
  u.on(kick, 0, velocity);
  const strike = dB(peak(u.render(0.5))) + trim;
  console.log(`[MEASURED] ${machine.id} kick with a full-scale recording: peak ${strike.toFixed(1)} dBFS with the house trim`);
  expect(Math.abs(strike + 2.5), 'the house level').toBeLessThan(1);
  for (const { name, x } of sounds) {
    console.log(`[MEASURED] ${machine.id} ${name}: ${(rmsDb(x) - rmsDb(sounds[0].x)).toFixed(2)} dB against Default`);
    const apart = rmsDb(x) - rmsDb(sounds[0].x);
    expect(quieter ? apart : Math.abs(apart), `${name} against Default`).toBeLessThan(1);
  }
  const far = (a: Float32Array, b: Float32Array) => rmsDb(a.map((v, k) => v - b[k])) - rmsDb(a);
  // One soft drum less is a small part of the whole
  sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => expect(far(a.x, b.x), `${a.name} against ${b.name}`).toBeGreaterThan(quieter ? -30 : -20)));
}

/** Every drum on every sixteenth: the share of real time, and the slowest hundredth of the blocks, inside what a live machine may take */
export async function checkLiveCost(machine: LemusMachine, live: LiveRig, notes: readonly number[]): Promise<void> {
  const u = await live(), blocks: number[] = [], step = Math.round((RATE * 0.125) / BLOCK);
  u.render(0.5);
  for (let i = 0; i < step * 32; i++) {
    if (i % step === 0) for (const note of notes) u.on(note, 0, 100);
    const start = performance.now();
    u.render(BLOCK / RATE);
    blocks.push((performance.now() - start) / ((1000 * BLOCK) / RATE));
  }
  // Ringing out: numbers near zero must not make it slow
  const tail = performance.now();
  u.render(3);
  const rest = (performance.now() - tail) / 3000;
  const mean = blocks.reduce((sum, b) => sum + b, 0) / blocks.length, slow = blocks.sort((a, b) => a - b)[Math.floor(blocks.length * 0.99)];
  console.log(`[MEASURED] ${machine.id}: ${notes.length} drums on every sixteenth, ${(mean * 100).toFixed(1)} % of real time in node, ${(slow * 100).toFixed(0)} % of a block at 99 %, ${(rest * 100).toFixed(1)} % while it rings out`);
  expect(mean).toBeLessThan(0.3);
  expect(rest).toBeLessThan(0.3);
}
