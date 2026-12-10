import { describe, it, expect } from 'vitest';
import { importedSongTitle } from '../songBranches';

describe('importedSongTitle', () => {
  it('drops the parser format tag so the tab names the format once', () => {
    expect(importedSongTitle('blob [Richard Joseph v49] (12 smp, 1 sub)')).toBe('blob');
    expect(importedSongTitle('tune [Medley] (3 subsongs)')).toBe('tune');
    expect(importedSongTitle('title [Mark II]')).toBe('title');
  });

  it('keeps a name with no trailing tag', () => {
    expect(importedSongTitle('[intro] song')).toBe('[intro] song');
    expect(importedSongTitle('Cannon Fodder')).toBe('Cannon Fodder');
  });
});
