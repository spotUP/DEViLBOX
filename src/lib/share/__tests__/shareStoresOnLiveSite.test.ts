/**
 * Owner 2026-12-05: a share made on localhost gave "This share link has
 * expired or does not exist." The link names the live site, but the song was
 * stored on the local server. From localhost the song must go to the live API.
 */
import { describe, it, expect, vi } from 'vitest';

describe('share API base', () => {
  it('stores a localhost share on the live server the link names', async () => {
    vi.stubGlobal('location', { hostname: 'localhost' });
    vi.resetModules();
    const { SHARE_API_URL } = await import('@lib/apiBase');
    expect(SHARE_API_URL).toBe('https://devilbox.uprough.net/api');
    vi.unstubAllGlobals();
  });
});
