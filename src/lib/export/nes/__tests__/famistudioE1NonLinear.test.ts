import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6) with F-3 + the given E1/E2 value on pulse 2 row 0, under non-linear pitch.
function nesE1(type: number, value: number): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => (ch === 1 && r === 0
      ? { ...empty(), note: 5, octave: 3, effects: [{ type, value }] } : empty())) });
  }
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [], samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

// Signed step bytes of every FamiStudio 0x50 slide note in the song.
const slideSteps = (music: Uint8Array): number[] =>
  [...music].flatMap((b, i) => (b === 0x50 ? [(music[i + 1] << 24) >> 24] : []));

describe('FamiStudio export: E1/E2 note slide under non-linear pitch', () => {
  // Furnace E1xy sets portaSpeed = x*4 (playback.cpp 0xe1); non-linear pitch uses multiplier 1 and the porta runs on
  // tick 0 (playback.cpp NOTE_PORTA), moving the period x*4 per tick (nes.cpp NOTE_PORTA). infinity.fur forced to
  // linearPitch 0, pulse 2 order 6 row 16 G-3 E1 A2: Furnace reaches A-3 (261) on the note frame; the export used the
  // FamiTracker Qxy speed 2x+1 (42 half-periods) and played 271. The step is x*4 periods = 8x half-periods per frame.
  it('sends E1 81 as a 64 half-period step and E1 A2 as 80', () => {
    expect(slideSteps(furnaceToFamistudio(nesE1(0xe1, 0x81)).music)).toEqual([-64]);
    expect(slideSteps(furnaceToFamistudio(nesE1(0xe1, 0xa2)).music)).toEqual([-80]);
  });

  it('sends E2 31 as a 24 half-period step down', () => {
    expect(slideSteps(furnaceToFamistudio(nesE1(0xe2, 0x31)).music)).toEqual([24]);
  });
});
