import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });
const A4: Partial<Cell> = { note: 10, octave: 4, instrument: 0 };

// 50 Hz, speed 6: row r starts at frame 7.2 r. Pulse 1 plays instrument 0 (volume + duty macros) on the given rows.
function pal(rows: Record<number, Partial<Cell>>): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) patterns.set(`0_${ch}_0`, { rows: Array.from({ length: 10 }, (_, r) => (ch === 0 && rows[r] ? { ...empty(), ...rows[r] } : empty())) });
  const mac = (code: number, data: number[]) => ({ code, type: 0, length: data.length, loop: -1, release: -1, delay: 0, speed: 1, data });
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 50, patLen: 10, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns,
    instruments: [{ name: 'lead', type: 34, macros: [mac(0, [15, 14, 13, 12, 11, 10, 9, 8]), mac(2, [2, 0, 1, 0, 2, 1])], samples: [], wavetables: [] }],
    samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

describe('FamiStudio export: macro start-phase copy of a delayed note', () => {
  // Row 7 (frame 50.4) with ED01 (+1.2 frames, rounded to 1) plays on frame 51 at phase 0.6: past the -0.5..0.5 the
  // resampler takes, frame 0 read tick -1 and the copy got NaN volume and duty bytes (turtle_byte pulse 1, frames 555-569).
  // Its phase is -0.4, the same as row 3 (frame 21.6 on frame 22), so it must reuse row 3's copy: same envelopes.
  it('gives a delayed note past phase 0.5 the same envelopes as an undelayed note at that phase', () => {
    const plain = furnaceToFamistudio(pal({ 3: A4 }));
    const both = furnaceToFamistudio(pal({ 3: A4, 7: { ...A4, effects: [{ type: 0xed, value: 1 }] } }));
    expect(both.sizes.header).toBe(plain.sizes.header); // one instrument record, no second copy
    expect(both.sizes.envelopes).toBe(plain.sizes.envelopes);
  });
});
