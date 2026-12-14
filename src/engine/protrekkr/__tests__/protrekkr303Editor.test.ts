import { describe, expect, it } from 'vitest';
import {
  PTK303_ACCENT, PTK303_NOTE, PTK303_SLIDE, ptk303PatternIndex, ptk303PatternOp, ptk303ShiftTones, ptk303StepIndex, ptk303WrapStep,
} from '../protrekkr303Editor';

describe('protrekkr303Editor', () => {
  it('indexes steps and patterns as the shim field table', () => {
    expect(ptk303StepIndex(1, 2, 3)).toBe(512 + 32 + 3);
    expect(ptk303PatternIndex(1, 31)).toBe(63);
  });

  it('wraps Step Back / Forward inside the pattern length', () => {
    expect(ptk303WrapStep(0, -1, 16)).toBe(15);
    expect(ptk303WrapStep(7, 1, 8)).toBe(0);
    expect(ptk303WrapStep(3, 1, 0)).toBe(0);
  });

  it('keeps edge tones on All Notes Up / Down', () => {
    expect(ptk303ShiftTones([0, 5, 12], 1)).toEqual([1, 6, 12]);
    expect(ptk303ShiftTones([0, 5, 12], -1)).toEqual([0, 4, 11]);
  });

  it('clears to zero, resets to notes, and keeps unknown flag bits', () => {
    const p = { tone: [5, 7], flags: [PTK303_SLIDE | PTK303_ACCENT | 0x100, PTK303_NOTE] };
    expect(ptk303PatternOp(p, 'clear')).toEqual({ tone: [0, 0], flags: [0x100, 0] });
    expect(ptk303PatternOp(p, 'reset')).toEqual({ tone: [0, 0], flags: [0x100 | PTK303_NOTE, PTK303_NOTE] });
  });

  it('randomizes only what each Random button changes', () => {
    const p = { tone: [5, 7], flags: [PTK303_NOTE, 0] };
    const one = () => 1;
    expect(ptk303PatternOp(p, 'randomTones', () => 12).tone).toEqual([12, 12]);
    expect(ptk303PatternOp(p, 'randomNotes', one)).toEqual({ tone: [5, 7], flags: [PTK303_NOTE, PTK303_NOTE] });
    expect(ptk303PatternOp(p, 'randomFlags', one).flags).toEqual([31, 15]);
  });
});
