/** Jukebox rows without a name (2026-12-23): each of these songs gets a registry key from its own bytes. */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { detectFormatFromContent } from '../FormatRegistry';

const key = (path: string): string | undefined => detectFormatFromContent(
  path.split('/').pop()!.toLowerCase(), new Uint8Array(readFileSync(`public/data/songs/${path}`)))?.key;

describe('saves are named by their bytes', () => {
  it.each([
    ['8 Voices/Demo-SongI', 'voices8'],
    ['ad-lib/AdLib Tracker 2/Konakonaa/matte-black-furnace.snm', 'snevenTracker'],
    ['appetizer/lieder/Klassik.song', 'iffSmus'],
    ['behringer-td-3/Acid Pattern 1.seq', 'td3'],
    ['bugmon/BOOM', 'sidmon1'],
    ['bugmon/SLETTER', 'sidmon1'],
  ])('%s is %s', (path, expected) => expect(key(path)).toBe(expected));

  it('leaves a .seq without the TD-3 header unnamed', () => {
    expect(detectFormatFromContent('ghsc1.seq', new Uint8Array(64))).toBeNull();
  });
});
