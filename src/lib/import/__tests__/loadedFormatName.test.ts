import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadedFormat } from '../FormatRegistry';

const loadedFormatName = (name: string | null, bytes: Uint8Array | null = null): string | null => loadedFormat(name, bytes)?.label ?? null;

describe('loadedFormatName', () => {
  it('names the loaded module from the format registry', () => {
    expect(loadedFormatName('drwho_final4.dsym')).toBe('Digital Symphony');
    expect(loadedFormatName('song.mod')).toBe('ProTracker MOD');
    expect(loadedFormatName('fc.tune')).toBe('Future Composer');
    expect(loadedFormatName('Commando.sid')).toBe('C64 SID');
  });

  it('names a shared-extension song by its content when the bytes are held', () => {
    // blob.sng is Richard Joseph (RJP1SMOD); the name alone answers Zound Monitor.
    const rj = new Uint8Array(readFileSync('public/data/songs/richard-joseph/Richard Joseph/blob.sng'));
    expect(loadedFormatName('blob.sng')).toBe('Zound Monitor');
    expect(loadedFormatName('blob.sng', rj)).toBe('Richard Joseph');
  });

  it('shows nothing for a new song or an unknown name', () => {
    expect(loadedFormatName(null)).toBeNull();
    expect(loadedFormatName('notes.txt')).toBeNull();
  });
});
