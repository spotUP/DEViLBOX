/**
 * Owner report 2026-12-06 (Future Composer): typed values in the instrument step table wrote nothing unless the
 * tracker's edit mode was on and the song stopped. An instrument table is not a song: it always writes at the cursor.
 */
import { describe, it, expect } from 'vitest';
import { entryModes } from '../formatKeyboard';
import { planCursorEntry } from '@/lib/tracker/formatEntryPlan';

const ctx = (modes: { recordMode: boolean; isPlaying: boolean }) => ({
  ...modes, cursorRow: 3, playbackRow: 7, editStep: 1, numRows: 16, recQuantEnabled: false, recQuantRes: 1,
});

describe('instrument table entry', () => {
  it('writes at the cursor with edit mode off and a song playing', () => {
    const plan = planCursorEntry(ctx(entryModes({ alwaysWrites: true, isPlaying: () => true }, false)));
    expect(plan.write).toBe(true);
    expect(plan).toMatchObject({ row: 3 });
  });

  it('a pattern still writes nothing with edit mode off', () => {
    expect(planCursorEntry(ctx(entryModes({ isPlaying: () => false }, false))).write).toBe(false);
  });
});
