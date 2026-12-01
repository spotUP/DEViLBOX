import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6, non-linear pitch): pulse 2 plays E-3 on row 0, then A#-3 + 03 xx on row 2
// (infinity_lp0 order 15 rows 14-16).
function nesPorta(speed: number): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => {
      if (ch !== 1) return empty();
      if (r === 0) return { ...empty(), note: 5, octave: 3, instrument: 0 };
      if (r === 2) return { ...empty(), note: 11, octave: 3, effects: [{ type: 0x03, value: speed }] };
      return empty();
    }) });
  }
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'Lead', type: 34, macros: [], samples: [], wavetables: [] }], samples: [],
    compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

describe('FamiStudio export: non-linear 03 faster than the distance', () => {
  // nes.cpp NOTE_PORTA moves baseFreq by the speed and stops on the target; playback.cpp runs it on the first tick.
  // 03 8F (143 periods per tick) covers E-3 -> A#-3 (~98 periods) on the row tick, so Furnace plays the target at once.
  // A 0x50 slide step is capped at 127 half-periods and played 264 on the row frame (Furnace 229, infinity_lp0 frame 2379).
  it('plays the target note with no attack instead of a capped 0x50 slide', () => {
    const music = [...furnaceToFamistudio(nesPorta(0x8f)).music];
    expect(music.includes(0x50)).toBe(false);
    expect(music.includes(0x43)).toBe(true);
  });

  it('keeps the 0x50 slide when the porta needs several ticks', () => {
    expect([...furnaceToFamistudio(nesPorta(0x08)).music].includes(0x50)).toBe(true);
  });
});
