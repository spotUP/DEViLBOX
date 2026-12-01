import { describe, expect, it } from 'vitest';
import { encodeEnvelope, furnaceToFamistudio, noiseNote } from '../famistudioSong';
import { convertFurnaceNoteValue } from '../../../import/formats/furnace/FurnacePatternParser';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });
const HAT: Cell = { ...empty(), note: 1, octave: 2, instrument: 0 };

// One NES song (60 Hz, proper noise layout): the noise channel plays HAT with infinity_lp0's Hat pitch macro
// (absolute -15, 31, 0 at speed 1) and no arp macro.
function nesNoisePitch(): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => (ch === 3 && r === 0 ? HAT : empty())) });
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'Hat', type: 34, macros: [
      { code: 0, type: 0, mode: 0, length: 4, loop: -1, release: -1, delay: 0, speed: 1, data: [9, 11, 10, 5] },
      { code: 4, type: 0, mode: 0, length: 3, loop: -1, release: -1, delay: 0, speed: 1, data: [-15, 31, 0] },
    ], samples: [], wavetables: [] }],
    samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4, properNoiseLayout: true },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

const contains = (hay: ArrayLike<number>, needle: number[]): boolean => {
  const h = Array.from(hay);
  return h.some((_, i) => needle.every((b, j) => h[i + j] === b));
};

describe('FamiStudio export: noise pitch macro', () => {
  // nes.cpp:348-355 + 379: Furnace adds the pitch macro to the noise position; the driver has no noise pitch envelope
  // (famistudio_ca65.s noise period). Dropped, infinity_lp0 frame 2861 played period 6 for Furnace's 5.
  it('folds the pitch macro into the noise arp override', () => {
    const nv = convertFurnaceNoteValue(HAT), n = noiseNote(nv, true);
    const env = encodeEnvelope([-15, 31, 0].map((p) => noiseNote(nv + p, true) - n), -1, -1, 'arp');
    expect(contains(furnaceToFamistudio(nesNoisePitch()).music, env)).toBe(true);
  });
});
