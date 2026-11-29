/**
 * The pattern view keeps scrolling when a UADE song plays past its scanned
 * grid (owner 2026-11-28, UADE-SCROLLER-HALT). The enhanced scan stops at the
 * song's first loop, the engine plays on, and the tick count went past the
 * grid: tickGridPosition held the last row for the rest of the song while the
 * music and the meters ran. The scan now reports the rows of the loop it
 * stopped on (uadeLoopRows) and the grid and the DJ deck's row timeline
 * repeat them.
 */
import { describe, it, expect } from 'vitest';
import { tickGridPosition, type TickGrid } from '../tickGridPosition';
import { rowAtTime, type SongRowTimeline } from '@/engine/dj/songRowTimeline';

// 150 scanned rows in patterns of 64; the scan stopped on a 100-row loop: rows 50..149 repeat.
const grid: TickGrid = { speed: 6, songPositions: [0, 1, 2], patternLengths: [64, 64, 22], loopRows: 100 };
const at = (row: number) => tickGridPosition(row * 6, grid);

describe('a UADE scan grid past its end', () => {
  it('goes on from the loop start, not parked on the last row', () => {
    expect(at(149)).toEqual({ songPos: 2, row: 21 });
    expect(at(150)).toEqual({ songPos: 0, row: 50 });
    expect(at(164)).toEqual({ songPos: 1, row: 0 });
    expect(at(249)).toEqual({ songPos: 2, row: 21 });
    expect(at(250)).toEqual({ songPos: 0, row: 50 });
  });

  it('holds the last row when the scan found no loop', () => {
    expect(tickGridPosition(999 * 6, { ...grid, loopRows: undefined })).toEqual({ songPos: 2, row: 21 });
    expect(tickGridPosition(999 * 6, { ...grid, loopRows: 0 })).toEqual({ songPos: 2, row: 21 });
  });

  it('the deck row timeline repeats the loop past the end of the walk', () => {
    const tl: SongRowTimeline = {
      timesMs: Float64Array.from([0, 100, 200, 300]), songPos: Int32Array.from([0, 0, 0, 0]),
      pattPos: Int32Array.from([0, 1, 2, 3]), endMs: 400, loopStartMs: 200,
    };
    expect(rowAtTime(tl, 399)?.pattPos).toBe(3);
    expect(rowAtTime(tl, 400)?.pattPos).toBe(2);
    expect(rowAtTime(tl, 550)?.pattPos).toBe(3);
    expect(rowAtTime(tl, 600)?.pattPos).toBe(2);
    expect(rowAtTime({ ...tl, loopStartMs: undefined }, 600)?.pattPos).toBe(3);
  });
});
