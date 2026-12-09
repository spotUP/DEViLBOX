import { describe, it, expect } from 'vitest';
import { hippelRowAt, type HippelCellSpans, type HippelCellSpan } from '../hippelCellSpans';

// One voice of one step laid out like prehistoric_tale.hipc step 9: an event of
// row speed 3 lasts 4 steps, so the grid shows its cell, then 3 empty rows.
const cell = (offset: number): HippelCellSpan => ({ offset, length: 2, baseline: {} as HippelCellSpan['baseline'], encode: () => null });
const row = [cell(346), null, null, null, cell(350), null, null, null, cell(352), null, null, null];
const spans = [[row]] as unknown as HippelCellSpans;

describe('Hippel CoSo playhead', () => {
  it('moves one row per step inside a multi-step event, not one jump per event', () => {
    // Event at 350 is playing (next byte 352); wait counts 3 -> 0 over its 4 steps.
    expect([3, 2, 1, 0].map((w) => hippelRowAt(spans, 0, 352, 0, w))).toEqual([4, 5, 6, 7]);
    // Last event of the step runs to the step's end.
    expect([3, 2, 1, 0].map((w) => hippelRowAt(spans, 0, 354, 0, w))).toEqual([8, 9, 10, 11]);
  });

  it('stays on the cell row when the decoder reports no wait (one row per step formats)', () => {
    expect(hippelRowAt(spans, 0, 352)).toBe(4);
    expect(hippelRowAt(spans, 0, 352, 0, -1)).toBe(4);
  });
});
