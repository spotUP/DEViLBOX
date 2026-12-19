/**
 * "i cant flick the switches on the (Modland) songs in the jukebox"
 * (2026-10-07). A Modland row has no local file, and every fault switch was
 * disabled until a file was selected - so a format with nothing local could
 * never be reported. Its report now names the Modland song it fetched, or the
 * row itself before anything was fetched.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';

// openSong loads 1400 modules, over a minute on a busy machine, and is not what these tests check.
vi.mock('@/lib/song/openSong', () => ({ openSong: vi.fn(async () => ({ ok: true })) }));
vi.mock('@/bridge/handlers/writeHandlers', () => ({ loadFile: vi.fn(), dismissErrors: vi.fn(), dismissModal: vi.fn(), play: vi.fn() }));

const INDEX = { gaps: [{ formatKey: 'zoundMonitor', label: 'Zound Monitor' }], dirs: [], entries: [] };

describe('jukebox Modland rows', { timeout: 60000 }, () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('a Modland row can be reported before a song is fetched', async () => {
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
      if (String(url).endsWith('/data/songs/index.json')) return new Response(JSON.stringify(INDEX));
      if (String(url).includes('/push-updates')) { posts.push(init?.body ?? ''); return new Response('{}'); }
      if (String(url).includes('/get-data')) return new Response('{}');
      return new Response('', { status: 404 });
    }));
    const { JukeboxPanel } = await import('../JukeboxPanel');
    const { findAllByText, container } = render(<JukeboxPanel onClose={() => {}} />);
    await findAllByText(/Zound Monitor/);

    const silent = container.querySelector('[title="Loads and plays, but no audio (Alt+2)"] button, button[title="Loads and plays, but no audio (Alt+2)"]') as HTMLButtonElement | null;
    expect(silent, 'the Silent switch renders').not.toBeNull();
    expect(silent!.disabled).toBe(false);

    fireEvent.keyDown(window, { key: '™', code: 'Digit2', altKey: true });
    await waitFor(() => expect(posts.some((b) => b.includes('Zound Monitor') && b.includes('silent'))).toBe(true));
  });

  it('asks Modland for songs of the row\'s own format, and for nothing when Modland has none', async () => {
    const searches: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(String(url), 'http://localhost');
      if (u.pathname === '/data/songs/index.json') {
        return new Response(JSON.stringify({ ...INDEX, gaps: [
          { formatKey: 'bladePacker', label: 'Blade Packer', modlandFormat: 'Unique Development' },
          { formatKey: 'iceTracker', label: 'IceTracker' },
        ] }));
      }
      if (u.pathname.endsWith('/modland/search')) { searches.push(u); return new Response(JSON.stringify({ results: [] })); }
      return new Response('{}');
    }));
    const { JukeboxPanel } = await import('../JukeboxPanel');
    const { findByText, findAllByText } = render(<JukeboxPanel onClose={() => {}} />);

    fireEvent.doubleClick((await findAllByText(/Blade Packer/))[0]);
    await findByText('Modland has no Blade Packer songs');
    expect(searches.map((u) => [u.searchParams.get('format'), u.searchParams.get('q')])).toEqual([['Unique Development', null]]);

    const iceTracker = (await findAllByText(/IceTracker/))[0];
    fireEvent.click(iceTracker);
    fireEvent.doubleClick(iceTracker);
    await findByText('Modland has no IceTracker songs');
    expect(searches).toHaveLength(1);
  });

  it('shows a merged row\'s verdict on the row that stays, unless that row has its own', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      'modland-uade_ah': { status: 'crashes' }, 'modland-uade_cd': { status: 'crashes' }, 'core-design': { status: 'works' },
    }))));
    const { loadVerdicts } = await import('@/lib/jukebox/faultReports');
    const verdicts = await loadVerdicts({ 'modland-uade_ah': 'ashley-hogg', 'modland-uade_cd': 'core-design' });
    expect(verdicts['ashley-hogg']?.status).toBe('crashes');
    expect(verdicts['core-design']?.status).toBe('works');
  });
});
