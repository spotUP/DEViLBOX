import { describe, expect, it } from 'vitest';
import { chordFormatFacts, rowsPerChordFor } from '../planner';

describe('chordFormatFacts', () => {
  it('allows note columns and arpeggio effects only in the classic editor', () => {
    expect(chordFormatFacts('classic', { synthType: 'Sampler' })).toMatchObject({ noteColumns: true, arpeggioEffect: true, instrumentIsSample: true });
    expect(chordFormatFacts('furnace', { synthType: 'TB303' })).toMatchObject({ noteColumns: false, arpeggioEffect: false, instrumentIsSample: false });
  });
});

describe('rowsPerChordFor', () => {
  it('splits the rows left after the start row, at least one row each', () => {
    expect(rowsPerChordFor(64, 0, 4)).toBe(16);
    expect(rowsPerChordFor(64, 16, 4)).toBe(12);
    expect(rowsPerChordFor(64, 63, 4)).toBe(1);
    expect(rowsPerChordFor(64, 0, 0)).toBe(64);
  });
});
