/**
 * A precache download that fails flags the track bad, so it shows in the Re-test Bad list
 * (salvaged stash 2026-12-01-13; HEAD reports it through recordTrackLoad).
 */
import { describe, expect, it, vi } from 'vitest';
import { applyLoadOutcome } from '@/lib/dj/playlistTrackSource';

const playlists = [{
  id: 'p1',
  tracks: [{ fileName: 'hvsc:MUSICIANS/X/x.sid', trackName: 'x', isBad: false } as Record<string, unknown>],
}];

vi.mock('@/stores/useDJPlaylistStore', () => ({
  useDJPlaylistStore: {
    getState: () => ({
      playlists,
      recordTrackLoad: (fileName: string, outcome: { ok: true } | { ok: false; reason: string }) =>
        applyLoadOutcome(playlists as never, fileName, outcome, 1),
    }),
  },
}));
vi.mock('../DJAudioCache', () => ({ getCachedFilenames: async () => new Set<string>(), cacheSourceFile: async () => {} }));
vi.mock('../DJPipeline', () => ({ getDJPipeline: () => ({ loadOrEnqueue: async () => {} }) }));
vi.mock('@/lib/hvscApi', () => ({ downloadHVSCFile: async () => { throw new Error('HTTP 500'); } }));

describe('precachePlaylist failure', () => {
  it('marks the failed track bad with the reason', async () => {
    const { precachePlaylist } = await import('../DJPlaylistPrecache');
    const r = await precachePlaylist('p1');
    expect(r.failed).toBe(1);
    expect(playlists[0].tracks[0]).toMatchObject({ isBad: true, badReason: 'HTTP 500' });
  });
});
