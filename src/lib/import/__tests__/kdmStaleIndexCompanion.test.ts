/**
 * The file browser door: flysong.kdm opened from songs/ken-silverman-kdm/ asked
 * for waves.kwv (2026-12-05). The song index lists that folder; a copy older than
 * the bank (the folder held only the two .kdm files until 2026-11-28) was taken
 * as the whole truth, so the server, which has waves.kwv, was never asked.
 */
import { describe, it, expect } from 'vitest';
import { gatherCompanions, type CompanionIO } from '../companionFetch';

const BANK = new Uint8Array([1, 2, 3]).buffer;

function io(withFresh: boolean): CompanionIO & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    listing: async () => ({ siblings: ['flysong.kdm', 'kdmsong.kdm'] }),
    read: async (path) => { reads.push(path); return path.endsWith('waves.kwv') ? BANK : null; },
    ...(withFresh ? { freshListing: async () => ({ siblings: ['flysong.kdm', 'kdmsong.kdm', 'waves.kwv'] }) } : {}),
  };
}

describe('gatherCompanions: a stale song index does not hide waves.kwv', () => {
  it('asks the server listing when the index lacks the bank a .kdm needs', async () => {
    const door = io(true);
    const found = await gatherCompanions('flysong.kdm', 'songs/ken-silverman-kdm/', undefined, door);
    expect([...found.keys()]).toEqual(['waves.kwv']);
    expect(door.reads).toEqual(['songs/ken-silverman-kdm/waves.kwv']);
  });

  it('finds nothing without a fresh listing (the old behaviour, kept for IO without a server)', async () => {
    const found = await gatherCompanions('flysong.kdm', 'songs/ken-silverman-kdm/', undefined, io(false));
    expect(found.size).toBe(0);
  });
});
