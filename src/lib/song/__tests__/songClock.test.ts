/**
 * The tracker time readout (owner 2026-12-10, SONG-TIME-DISPLAY): "we dont
 * show how long songs are and current playing time we should". Total length
 * is the grid walk's end (row = speed x 2.5 / BPM s, Fxx included, as the
 * grid-vs-UADE length tests count it); play time is the heard row's song time.
 */
import { describe, it, expect } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { songRowTimeline, EMPTY_ROW_TIMELINE } from '@/engine/dj/songRowTimeline';
import { songLengthMs, songElapsedMs, songTimeLabel } from '../songClock';

function pattern(id: number, speedAt?: [number, number]) {
  return {
    id: `p${id}`, name: '', length: 64,
    channels: [0, 1, 2, 3].map((c) => ({
      id: `c${c}`, name: '', muted: false, solo: false, collapsed: false, volume: 64, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: 64 }, (_, r) => ({
        note: r % 8 === 0 ? 49 : 0, instrument: 1, volume: 0,
        effTyp: c === 0 && speedAt && r === speedAt[0] ? 0x0f : 0, eff: c === 0 && speedAt && r === speedAt[0] ? speedAt[1] : 0,
      })),
    })),
  };
}

// Pattern 0: rows 0-31 at speed 6 (0.12 s), F03 at row 32: 32 rows of 0.06 s; pattern 1: 64 rows of 0.06 s.
const song = {
  name: 'clock', format: 'MOD', initialSpeed: 6, initialBPM: 125, songLength: 2, restartPosition: 0,
  songPositions: [0, 1], patterns: [pattern(0, [32, 3]), pattern(1)], instruments: [], numChannels: 4,
} as unknown as TrackerSong;

describe('song time readout', () => {
  const tl = songRowTimeline(song);

  it('gives the grid walk length of a song of known length, SongDB only when there is no grid', () => {
    expect(songLengthMs(tl, 99_000)).toBeCloseTo(9600, 6);
    expect(songLengthMs(EMPTY_ROW_TIMELINE, 99_000)).toBe(99_000);
    expect(songLengthMs(EMPTY_ROW_TIMELINE, 0)).toBeUndefined();
  });

  it('follows the heard row: song time of the row plus the share of it heard', () => {
    // Position 1 row 0 starts at 5.76 s; 30 ms into its 60 ms row.
    expect(songElapsedMs(tl, { position: 1, row: 0, time: 10, duration: 0.06 }, 10.03, 4)).toBeCloseTo(5790, 6);
    expect(songElapsedMs(tl, { position: 0, row: 33, time: 3, duration: 0.06 }, 3, 0)).toBeCloseTo(3900, 6);
    expect(songElapsedMs(tl, null, 3, 0)).toBe(0);
  });

  it('counts audio time since the first heard row when the song has no walked rows', () => {
    expect(songElapsedMs(EMPTY_ROW_TIMELINE, { position: 0, row: 5, time: 4.9, duration: 0.02 }, 5, 2)).toBeCloseTo(3000, 6);
  });

  it('labels elapsed / total, elapsed alone without a length', () => {
    expect(songTimeLabel(5790, 9600)).toBe('0:06 / 0:10');
    expect(songTimeLabel(62_000, undefined)).toBe('1:02');
  });
});
