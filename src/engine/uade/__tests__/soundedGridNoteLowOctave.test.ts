/**
 * soundedGridNote applies playTranspose to the octave below C-0 too (stored -12..-1, src/lib/tracker/noteValue.ts),
 * and counts pitch steps, not stored values, across C-0 (0 is the empty cell, not a pitch). It used to return a low
 * note unchanged (dropping the transpose) and add the transpose to the stored value (one semitone off across C-0).
 */
import { describe, it, expect } from 'vitest';
import { soundedGridNote } from '../soundedGridNote';
import type { UADEPatternLayout } from '../UADEPatternEncoder';

const shifted = (t: number) => ({ formatId: 'pumaTracker', playTranspose: () => t }) as unknown as UADEPatternLayout;

describe('soundedGridNote across C-0', () => {
  it('a low-octave note takes the transpose', () => {
    expect(soundedGridNote(shifted(12), -12, 0, 0, 0)).toBe(1); // c_1 + 12 = C-0
    expect(soundedGridNote(shifted(2), -3, 0, 0, 0)).toBe(-1); // stored -3 (pitch -2) + 2 = pitch 0 = b_1 (stored -1)
  });
  it('a transpose crossing C-0 counts pitches, not stored values', () => {
    expect(soundedGridNote(shifted(-1), 1, 0, 0, 0)).toBe(-1); // C-0 - 1 = b_1 (stored -1)
    expect(soundedGridNote(shifted(-12), 1, 0, 0, 0)).toBe(-12); // C-0 - 12 = c_1
    expect(soundedGridNote(shifted(1), -1, 0, 0, 0)).toBe(1); // b_1 + 1 = C-0
  });
  it('empty, note-off and untransposed cells are unchanged', () => {
    expect(soundedGridNote(shifted(5), 0, 0, 0, 0)).toBe(0);
    expect(soundedGridNote(shifted(5), 97, 0, 0, 0)).toBe(97);
    expect(soundedGridNote(shifted(0), -5, 0, 0, 0)).toBe(-5);
    expect(soundedGridNote(shifted(3), 25, 0, 0, 0)).toBe(28);
  });
});
