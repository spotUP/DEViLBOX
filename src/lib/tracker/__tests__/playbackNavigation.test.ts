import { describe, it, expect } from 'vitest';
import { resolveScrollRow, isManualRowNavAllowed, resolveFormatViewRow } from '../playbackNavigation';

/**
 * M3: before this fix the pattern view hard-followed the play head whenever the
 * song was playing (ignoring the follow-playback flag) and ALL row navigation
 * was disabled during playback, so you could never reposition the edit cursor
 * while the song played. FT2 allows it via scroll-lock (follow off): the view
 * freezes on the cursor and manual row moves work.
 */
describe('playbackNavigation — scroll-lock policy (M3)', () => {
  describe('resolveScrollRow', () => {
    it('follows the play head while playing AND following', () => {
      expect(resolveScrollRow(true, true, 12, 3)).toBe(12);
    });

    it('locks to the cursor while playing with follow OFF (scroll-lock)', () => {
      expect(resolveScrollRow(true, false, 12, 3)).toBe(3);
    });

    it('stays on the cursor when stopped, regardless of follow', () => {
      expect(resolveScrollRow(false, true, 12, 3)).toBe(3);
      expect(resolveScrollRow(false, false, 12, 3)).toBe(3);
    });
  });

  describe('isManualRowNavAllowed', () => {
    it('is always allowed when stopped', () => {
      expect(isManualRowNavAllowed(false, true)).toBe(true);
      expect(isManualRowNavAllowed(false, false)).toBe(true);
    });

    it('is blocked while playing and following (play head owns the row)', () => {
      expect(isManualRowNavAllowed(true, true)).toBe(false);
    });

    it('is allowed while playing with follow OFF (scroll-lock live edit)', () => {
      expect(isManualRowNavAllowed(true, false)).toBe(true);
    });
  });
});

/** Owner 2026-12-08: a wheel scratch froze format pattern views - the format engine pauses, its row freezes. */
describe('resolveFormatViewRow during a scratch', () => {
  const base = { rowsArePositions: false, hostPlaying: true, hostRow: 10, clockPlaying: true, clockRow: 10, cursorRow: 3, followPlayback: true, rowCount: 64 };
  it('moves the grid row by the scratch offset from the frozen engine row', () => {
    expect(resolveFormatViewRow({ ...base, scratchRowOffset: 5.25 })).toEqual({ row: 15, rideClock: false, scratchFraction: 0.25 });
    expect(resolveFormatViewRow({ ...base, scratchRowOffset: -12.5 }).row).toBe(61);
  });
  it('leaves follow off, position matrices and no scratch alone', () => {
    expect(resolveFormatViewRow({ ...base, followPlayback: false, scratchRowOffset: 5 }).row).toBe(3);
    expect(resolveFormatViewRow({ ...base, rowsArePositions: true, scratchRowOffset: 5 }).row).toBe(10);
    expect(resolveFormatViewRow({ ...base, scratchRowOffset: null })).toEqual({ row: 10, rideClock: true, scratchFraction: null });
  });
});
