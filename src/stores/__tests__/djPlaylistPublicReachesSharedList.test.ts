/**
 * GET /api/playlists lists only shared_playlists rows, written by POST /api/playlists. The store's
 * auto-sync wrote playlists only to the private per-user file backup, so a playlist marked public
 * never reached the public list. publishSharedPlaylists (run with every sync) sends public ones.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useDJPlaylistStore, publishSharedPlaylists } from '../useDJPlaylistStore';
import { useAuthStore } from '../useAuthStore';

describe('a public playlist reaches the shared list', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('POSTs public playlists to /api/playlists once per edit, private ones never', async () => {
    vi.useFakeTimers(); // keep the debounced file sync out of this test
    const posts: { url: string; body: { playlistId: string; visibility: string } }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      posts.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: 'cloud-1' }));
    }));
    useAuthStore.setState({ token: 'tok', user: { id: 'u1', username: 'dj', createdAt: 0 } });
    const { createPlaylist } = useDJPlaylistStore.getState();
    const publicId = createPlaylist('Shared set', 'public');
    createPlaylist('Mine only');

    await publishSharedPlaylists();
    expect(posts.map((p) => [p.url.endsWith('/playlists'), p.body.playlistId, p.body.visibility]))
      .toEqual([[true, publicId, 'public']]);
    expect(useDJPlaylistStore.getState().playlists.find((p) => p.id === publicId)?.cloudId).toBe('cloud-1');

    await publishSharedPlaylists(); // unchanged: nothing sent again
    expect(posts).toHaveLength(1);
  });
});
