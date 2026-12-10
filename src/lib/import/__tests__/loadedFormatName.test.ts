import { describe, it, expect } from 'vitest';
import { loadedFormatName } from '../formatFilenameMatcher';

describe('loadedFormatName', () => {
  it('names the loaded module from the format registry', () => {
    expect(loadedFormatName('drwho_final4.dsym')).toBe('Digital Symphony');
    expect(loadedFormatName('song.mod')).toBe('ProTracker MOD');
    expect(loadedFormatName('fc.tune')).toBe('Future Composer');
    expect(loadedFormatName('Commando.sid')).toBe('C64 SID');
  });

  it('shows nothing for a new song or an unknown name', () => {
    expect(loadedFormatName(null)).toBeNull();
    expect(loadedFormatName('notes.txt')).toBeNull();
  });
});
