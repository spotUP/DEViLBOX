import { describe, it, expect } from 'vitest';
import { songNameFromFilename } from '../songNameFromFilename';

describe('songNameFromFilename', () => {
  it.each([
    ['med.sadman', 'sadman'],
    ['song.mod', 'song'],
    ['mdat.foo', 'foo'],
    ['plain', 'plain'],
    ['a.b.xm', 'a.b'],
    ['dir/sub/MED.Sadman', 'Sadman'],
  ])('%s -> %s', (input, out) => {
    expect(songNameFromFilename(input)).toBe(out);
  });
});
