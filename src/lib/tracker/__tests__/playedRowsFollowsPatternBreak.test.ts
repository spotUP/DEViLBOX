import { describe, it, expect } from 'vitest';
import { tickGridPosition } from '../tickGridPosition';
import { playedRowsOf, type WalkedSong } from '../orderWalk';
import type { Pattern } from '@/types';

// A 64-row pattern with one cell effect on channel 0 at `row` (Audio Sculpture daisy.adsc: D00 at row 23).
const pat = (row: number, effTyp: number, eff: number): Pattern => ({
  id: 'p', name: 'p', length: 64,
  channels: [{ rows: Array.from({ length: 64 }, (_, r) => (r === row ? { note: 0, instrument: 0, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 } : { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })) }],
} as unknown as Pattern);

const song = (patterns: Pattern[], order: number[]): WalkedSong => ({
  format: 'MOD', patterns, songPositions: order, songLength: order.length, initialSpeed: 6, initialBPM: 125,
});

describe('a tick-count follow plays the rows the player plays', () => {
  it('goes to the next position after a Dxx row', () => {
    const s = song([pat(23, 0x0d, 0), pat(63, 0, 0)], [0, 1]);
    const played = playedRowsOf(s, { loopFrom: 0 });
    expect(played).not.toBeNull();
    const grid = { speed: 6, songPositions: s.songPositions, patternLengths: [64, 64], played: played! };
    expect(tickGridPosition(23 * 6, grid)).toEqual({ songPos: 0, row: 23 });
    expect(tickGridPosition(24 * 6, grid)).toEqual({ songPos: 1, row: 0 });
    // the song goes round from loopFrom after the 24 + 64 rows
    expect(tickGridPosition((24 + 64) * 6, grid)).toEqual({ songPos: 0, row: 0 });
  });

  it('ignores Exx when the format has no extended commands (Audio Sculpture E = macro)', () => {
    const s = song([pat(5, 0x0e, 0xe4), pat(0, 0x0d, 0)], [0, 1]);
    const withDelay = playedRowsOf(s)!;
    const macro = playedRowsOf(s, { noExtended: true })!;
    expect(withDelay.tick[6] - withDelay.tick[5]).toBe(30);
    expect(macro.tick[6] - macro.tick[5]).toBe(6);
  });

  it('keeps the plain grid when no flow command moves it', () => {
    expect(playedRowsOf(song([pat(0, 0, 0)], [0, 0]))).toBeNull();
  });
});
