/** P4-TYPEAHEAD (PT-1210 port): A-Z / 0-9 jumps to the first playlist entry with that first character. */
import { describe, it, expect } from 'vitest';
import { typeAheadIndex } from '../DJPlaylistSort';

const names = ['1942 theme', 'Acid Rain', 'beta', ' Cosmic', 'Axel F'];

describe('typeAheadIndex', () => {
  it('finds the first entry, case-insensitive', () => {
    expect(typeAheadIndex(names, 'a')).toBe(1);
    expect(typeAheadIndex(names, 'B')).toBe(2);
    expect(typeAheadIndex(names, '1')).toBe(0);
  });
  it('ignores leading spaces, misses and non A-Z / 0-9 keys', () => {
    expect(typeAheadIndex(names, 'c')).toBe(3);
    expect(typeAheadIndex(names, 'z')).toBe(-1);
    expect(typeAheadIndex(names, 'ArrowUp')).toBe(-1);
    expect(typeAheadIndex(names, ' ')).toBe(-1);
  });
});
