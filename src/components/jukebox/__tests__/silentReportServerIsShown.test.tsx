/**
 * The jukebox read its saved reports once. With the report server down at that
 * moment it showed an empty list and no reason, and 160 reports looked lost
 * (2026-12-19). It now says the server does not answer, and asks again.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';

vi.mock('@/lib/song/openSong', () => ({ openSong: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/bridge/handlers/writeHandlers', () => ({ loadFile: vi.fn(), dismissErrors: vi.fn(), dismissModal: vi.fn(), play: vi.fn() }));

const INDEX = { gaps: [{ formatKey: 'zoundMonitor', label: 'Zound Monitor' }], dirs: [], entries: [], aliases: {} };

describe('jukebox with the report server down', { timeout: 60000 }, () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('says so, then shows the reports once the server answers', async () => {
    let up = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).endsWith('/data/songs/index.json')) return new Response(JSON.stringify(INDEX));
      if (!up) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ 'modland-zoundMonitor': { status: 'silent', faults: ['silent'] } }));
    }));
    const { JukeboxPanel } = await import('../JukeboxPanel');
    const { findByText, queryByText, findAllByText } = render(<JukeboxPanel onClose={() => {}} />);
    await findByText(/Saved reports not shown/);

    up = true;
    await vi.waitFor(() => expect(queryByText(/Saved reports not shown/)).toBeNull(), { timeout: 9000 });
    expect((await findAllByText(/Silent/)).length).toBeGreaterThan(0);
  });
});
