/**
 * PLAYLIST-CLOUD-STALE regression: a lost login made every playlist push a silent
 * no-op, and any 403 (even 'Invalid file path') logged the user out.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { pushToCloud } from '@/lib/cloudSync';
import { listUserFiles } from '@/lib/serverFilesApi';
import { useCloudSync } from '@/hooks/useCloudSync';
import { useAuthStore } from '@/stores/useAuthStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';

const warnings = () =>
  useNotificationStore.getState().notifications.filter((n) => n.type === 'warning').map((n) => n.message);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const logIn = () =>
  useAuthStore.setState({ token: 't', user: { id: 'u1', username: 'spot' } as never });

beforeEach(() => {
  useNotificationStore.setState({ notifications: [] });
  useAuthStore.setState({ token: null, user: null });
});

describe('playlist cloud sync without a login', () => {
  it('warns once when a push is skipped, then the next login pushes the playlists', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return json(200, { id: 'f1', filename: 'x' });
      if (String(url).includes('/files?type=')) return json(200, { files: [] });
      return json(404, {});
    });
    vi.stubGlobal('fetch', fetchMock);

    await pushToCloud('dj-playlists', [{ id: 'p1' }]);
    await pushToCloud('dj-playlists', [{ id: 'p1' }]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(warnings()).toEqual(['Cloud sync is off: log in to back up playlists and settings']);

    useDJPlaylistStore.setState({
      playlists: [{ id: 'p1', name: 'Gig', tracks: [] }] as never,
    });
    renderHook(() => useCloudSync());
    logIn();

    await waitFor(() => {
      const posted = fetchMock.mock.calls
        .filter(([, init]) => init?.method === 'POST')
        .map(([, init]) => JSON.parse(String(init?.body)).filename);
      expect(posted).toContain('__sync_dj-playlists.json');
    });
    vi.unstubAllGlobals();
  });
});

describe('authFetch 403 handling', () => {
  it('keeps the login on a non-auth 403', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: 'Invalid file path' })));
    logIn();
    await expect(listUserFiles('presets')).rejects.toThrow();
    expect(useAuthStore.getState().token).toBe('t');
    vi.unstubAllGlobals();
  });

  it('logs out and says so when the token is invalid or expired', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(403, { error: 'Invalid or expired token' })));
    logIn();
    await expect(listUserFiles('presets')).rejects.toThrow();
    expect(useAuthStore.getState().token).toBeNull();
    expect(warnings()).toContain('Session expired, log in again');
    vi.unstubAllGlobals();
  });
});
