// The Atari ST checker (tools/atari-st-prg-check.mts) compares Hatari and psgplay tone lists sampled on a grid.
import { describe, expect, it } from 'vitest';
import { dominantPeriods, tonePeriods } from '../../../tools/atariToneSampling';

describe('Atari checker tone sampling', () => {
  it('samples a timer arpeggio faster than the grid as the same value at every phase', () => {
    // modmate/sitkoyin ch B: 238,357,300,357 one write every 0.19 ms; 8 fine reads per 2.5 ms sample.
    const arp = [238, 357, 300, 357];
    for (let phase = 0; phase < 4; phase++) {
      const fine = Array.from({ length: 64 }, (_, i) => [0, arp[(i + phase) % 4], 0]);
      expect(dominantPeriods(fine, 8).map((r) => r[1])).toEqual(new Array(8).fill(357));
    }
  });

  it('keeps a note held for the whole interval and breaks ties to the lowest period', () => {
    expect(dominantPeriods([[379, 238, 5], [379, 357, 5]], 2)).toEqual([[379, 238, 5]]);
    expect(dominantPeriods([[1, 1, 1]], 2)).toEqual([]);
  });

  it('reads the 12-bit tone periods of channels A-C from the registers', () => {
    expect(tonePeriods([0x65, 0x11, 0xee, 0x00, 0x2c, 0x01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([0x165, 0xee, 0x12c]);
  });
});
