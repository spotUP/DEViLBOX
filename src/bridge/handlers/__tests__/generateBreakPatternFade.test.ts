import { describe, it, expect } from 'vitest';
import { chopOptionsFrom } from '../slicerHandlers';
import { DEFAULT_CHOP_OPTIONS } from '@/lib/audio/BreakPatternGenerator';

describe('generate_break_pattern fade option', () => {
  it('passes fade through to the chop options', () => {
    const o = chopOptionsFrom({ fade: 0.7 });
    expect(typeof o).toBe('object');
    expect((o as { fade: number }).fade).toBe(0.7);
  });
  it('keeps the panel default when fade is unset', () => {
    expect((chopOptionsFrom({}) as { fade: number }).fade).toBe(DEFAULT_CHOP_OPTIONS.fade);
  });
  it('refuses fade outside 0-1', () => {
    expect(chopOptionsFrom({ fade: 2 })).toBe('fade must be 0-1');
  });
});
