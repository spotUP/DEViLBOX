import { describe, it, expect } from 'vitest';
import { workletRates, lowerRest, songLoad, songLoadTone, songLoadTitle, SONG_LOAD_WARNING, SONG_LOAD_ERROR } from '../songLoad';

describe('song load', () => {
  it('turns running totals into milliseconds per second', () => {
    expect(workletRates({ atMs: 1000, ms: [100, 5] }, { atMs: 3000, ms: [1100, 5, 40] })).toEqual([500, 0, 20]);
    expect(workletRates({ atMs: 1000, ms: [1] }, { atMs: 1000, ms: [2] })).toBeNull();
  });

  it('counts only what a processor costs above its stopped-song cost', () => {
    const load = songLoad([570, 40, 30], [0, 40, 10], ['engine', 'meter', 'mixer']);
    expect(load.percent).toBe(59); // 570 + 0 + 20 ms of 1000
    expect(load.appPercent).toBe(5);
    expect(load.top).toEqual({ processor: 'engine', percent: 57 });
  });

  it('counts everything as the song when no stopped reading exists', () => {
    expect(songLoad([300, 200], null, ['a', 'b']).percent).toBe(50);
  });

  it('never goes negative when a processor costs less than at rest, and names nothing when nothing costs', () => {
    const load = songLoad([10, 0], [50, 0], ['a', 'b']);
    expect(load.percent).toBe(0);
    expect(load.top).toBeNull();
  });

  it('keeps the lower stopped reading, so a ring-out is not taken for the app', () => {
    expect(lowerRest(null, [80, 5])).toEqual([80, 5]);
    expect(lowerRest([80, 5], [2, 9, 4])).toEqual([2, 5, 0]);
  });

  it('warns and errors at the limits', () => {
    expect(songLoadTone(SONG_LOAD_WARNING - 1)).toBe('normal');
    expect(songLoadTone(SONG_LOAD_WARNING)).toBe('warning');
    expect(songLoadTone(SONG_LOAD_ERROR)).toBe('error');
    expect(songLoadTone(140)).toBe('error');
  });

  it('says what is not measured and does not call it CPU', () => {
    const title = songLoadTitle(songLoad([570], null, ['engine']));
    expect(title).toContain('engine (57 %)');
    expect(title).toContain('not seen');
    expect(title + songLoadTitle(null)).not.toMatch(/cpu/i);
  });
});
