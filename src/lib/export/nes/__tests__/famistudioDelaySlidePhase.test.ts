import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });
const fx = (type: number, value: number) => ({ type, value });

// 50 Hz, speed 6: row r starts at frame 7.2 r. Pulse 1 plays the given rows with an instrument without macros.
function pal(rows: Record<number, Partial<Cell>>): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 10 }, (_, r) => (ch === 0 && rows[r] ? { ...empty(), ...rows[r] } : empty())) });
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 50, patLen: 10, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns, instruments: [{ name: 'lead', type: 34, macros: [], samples: [], wavetables: [] }],
    samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

const envelopes = (song: ReturnType<typeof furnaceToFamistudio>): number[] => {
  const at = song.sizes.header + song.sizes.samples;
  return [...song.music.slice(at, at + song.sizes.envelopes)];
};

describe('FamiStudio export: 02xx slide envelope of a delayed note', () => {
  // The slide envelope starts at the attack, so it must run at the attack's phase, not the row's. Row 3 (frame 21.6) attacks at
  // phase -0.4; row 7 (frame 50.4) + ED01 (1.2 frames) attacks at 51.6, also phase -0.4. The first 7 frames of both slides
  // (the plain one's whole span; the delayed row spans 50 -> 58 on the frame grid, one frame more) must be the same bytes. With the row phase (0.4) the delayed slide held a tick one frame late
  // (turtle_byte pulse 2 frame 351: 0220 under ED01).
  it('resamples the slide at the attack phase, like an undelayed note at that phase', () => {
    const A4 = { note: 10, octave: 4, instrument: 0 };
    const plain = furnaceToFamistudio(pal({ 3: { ...A4, effects: [fx(0x02, 0x20)] }, 4: { ...A4, effects: [fx(0x02, 0)] } }));
    const delayed = furnaceToFamistudio(pal({ 7: { ...A4, effects: [fx(0xed, 1), fx(0x02, 0x20)] }, 8: { ...A4, effects: [fx(0xed, 1), fx(0x02, 0)] } }));
    expect(envelopes(plain).length).toBeGreaterThan(0);
    expect(envelopes(delayed).slice(0, 8)).toEqual(envelopes(plain).slice(0, 8)); // first byte + 7 steps
  });
});
