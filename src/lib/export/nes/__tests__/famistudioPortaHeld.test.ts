import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6, linear pitch, 1/32 semitone per slide unit): pulse 2 plays D-4, 01 02 slides it up 48/128
// semitone from row 2 and more until the stop on row `stop`, then D#4 with 03 `speed` (Famitune1 order 4 rows 8-12).
function song(speed: number, flags: Record<string, boolean> = {}): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 16 }, (_, r) => {
      if (ch !== 1) return empty();
      if (r === 0) return { ...empty(), note: 3, octave: 4, instrument: 0 };
      if (r === 2) return { ...empty(), effects: [{ type: 0x01, value: 2 }] }; // 2 * 4 / 128 semitone per tick
      if (r === 4) return { ...empty(), note: 4, octave: 4, effects: [{ type: 0x03, value: speed }] }; // 96 of 128 units reached
      return empty();
    }) });
  }
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: 16, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'Lead', type: 34, macros: [], samples: [], wavetables: [] }], samples: [],
    compatFlags: { linearPitch: 2, pitchSlideSpeed: 4, ...flags },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}
/** The driver's "no attack" opcode straight before a D#4 note byte (table index 53, short form 41; D-4 is 40). */
const heldNote = (m: Parameters<typeof furnaceToFamistudio>[0]): boolean => {
  const b = [...furnaceToFamistudio(m).music];
  return b.some((v, i) => v === 0x43 && b[i + 1] === 41);
};

describe('FamiStudio export: 03 to the note the last slide reached', () => {
  // playback.cpp: inPorta && keyOn sets the porta target, no note-on, so the instrument macros run on.
  it('does not attack the note again', () => {
    expect(heldNote(song(0x12))).toBe(true);
    expect(furnaceToFamistudio(song(0x12)).lossy.some((l) => l.includes('shorter than a semitone'))).toBe(false);
  });
  it('reports the glide when the porta needs more than one tick', () => {
    expect(furnaceToFamistudio(song(0x01)).lossy.some((l) => l.includes('shorter than a semitone'))).toBe(true);
  });
  it('attacks when resetMacroOnPorta restarts the macros', () => {
    expect(heldNote(song(0x12, { resetMacroOnPorta: true }))).toBe(false);
  });
});
