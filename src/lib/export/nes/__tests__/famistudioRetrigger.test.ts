import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6): pulse 2 holds E-3 from row 0; row 4 carries only `retrig` (0C FF, or nothing)
// (infinity_lp0 pulse2 order 20 row 15: 0C FF on an empty row restarts Lead 3's macros before a 03 porta).
function nesRetrig(retrig: boolean): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => {
      if (ch !== 1) return empty();
      if (r === 0) return { ...empty(), note: 5, octave: 3, instrument: 0 };
      if (r === 4 && retrig) return { ...empty(), effects: [{ type: 0x0c, value: 0xff }] };
      return empty();
    }) });
  }
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'Lead', type: 34, macros: [{ code: 0, type: 0, length: 4, loop: -1, release: -1, delay: 0, speed: 1, data: [15, 12, 9, 6] }], samples: [], wavetables: [] }],
    samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

describe('FamiStudio export: 0Cxx retrigger', () => {
  // playback.cpp:1304-1311 / 2299-2307: 0Cxx sends NOTE_ON with DIV_NOTE_NULL on the row's first tick, so the held
  // note's macros restart. Ignored, the volume macro ran on from the note's own attack (infinity_lp0 frame 3159: vol 15 vs 14).
  it('re-attacks the held note on the 0C row', () => {
    const plain = furnaceToFamistudio(nesRetrig(false)), re = furnaceToFamistudio(nesRetrig(true));
    expect([...re.music]).not.toEqual([...plain.music]);
    expect([...re.lossy].some((l) => l.startsWith('effect 0C'))).toBe(false);
  });
});
