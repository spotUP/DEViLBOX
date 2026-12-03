import { describe, expect, it } from 'vitest';
import { furnaceToFamistudio } from '../famistudioSong';

type Cell = { note: number; octave: number; instrument: number; volume: number; effects: { type: number; value: number }[] };
const empty = (): Cell => ({ note: 0, octave: 0, instrument: -1, volume: -1, effects: [] });

// One NES song (60 Hz, speed 6): pulse 1 plays one note per row, row r with instrument r, each instrument its own volume macro.
function nesInstruments(n: number): Parameters<typeof furnaceToFamistudio>[0] {
  const patterns = new Map<string, { rows: Cell[] }>();
  for (let ch = 0; ch < 5; ch++) {
    patterns.set(`0_${ch}_0`, { rows: Array.from({ length: n }, (_, r) => (ch === 0 ? { ...empty(), note: 1 + (r % 12), octave: 3, instrument: r } : empty())) });
  }
  return {
    systems: [6], subsongs: [{ speed1: 6, speed2: 6, hz: 60, patLen: n, ordersLen: 1, orders: [[0], [0], [0], [0], [0]] }],
    patterns,
    instruments: Array.from({ length: n }, (_, i) => ({ name: `I${i}`, type: 34, macros: [{ code: 0, type: 0, length: 3, loop: -1, release: -1, delay: 0, speed: 1, data: [15, (i % 15) + 1, Math.floor(i / 15) % 16] }], samples: [], wavetables: [] })),
    samples: [], compatFlags: { linearPitch: 0, pitchSlideSpeed: 4 },
  } as unknown as Parameters<typeof furnaceToFamistudio>[0];
}

const hasSeq = (buf: ArrayLike<number>, seq: number[]): boolean => {
  for (let i = 0; i + seq.length <= buf.length; i++) if (seq.every((b, j) => buf[i + j] === b)) return true;
  return false;
};

describe('FamiStudio export: instruments past 64', () => {
  // player.s sets FAMISTUDIO_USE_INSTRUMENT_EXTENDED_RANGE: index 64-255 is opcode $54 + index byte (famistudio_ca65.s
  // @opcode_extended_instrument). Capped at 64, turtle_byte lost its phase copies and a duty macro played one frame late.
  it('keeps instruments 64-99 as their own instruments via the extended opcode', () => {
    const song = furnaceToFamistudio(nesInstruments(100));
    expect(song.lossy.some((l) => l.startsWith('instruments past'))).toBe(false);
    for (let i = 64; i < 100; i++) expect(hasSeq(song.music, [0x54, i])).toBe(true);
  });
  it('still reports instruments past the 256 the driver can index', () => {
    const song = furnaceToFamistudio(nesInstruments(260));
    // The report carries the dropped count ("instruments past 256: 4").
    expect(song.lossy.some((l) => l.startsWith('instruments past 256'))).toBe(true);
  });
});
