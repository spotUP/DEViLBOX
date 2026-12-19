/**
 * "it says there is no song available on modland for most" (2026-12-19). 33 of
 * the 52 Modland rows had no Modland folder and offered Play all the same.
 * A row with no song anywhere is now in the last group, without Play.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import { openSong } from '@/lib/song/openSong';
import { JukeboxPanel } from '../JukeboxPanel';

// openSong loads 1400 modules, over a minute on a busy machine, and is not what these tests check.
vi.mock('@/lib/song/openSong', () => ({ openSong: vi.fn(async () => ({ ok: true, companions: 0 })) }));

const SONG = 'pub/modules/TFMX/Chris Huelsbeck/mdat.danger freak';
const INDEX = {
  covered: 1,
  entries: [{ id: 'ahx', label: 'ahx', formatKey: 'ahx', files: ['/data/songs/ahx/a.ahx'], total: 1, dir: '/data/songs/ahx' }],
  dirs: {},
  gaps: [
    { formatKey: 'ansi', label: 'ANSI Music' },
    { formatKey: 'axs', label: 'AXS', modlandFormat: 'AXS' },
    { formatKey: 'uade_tfmx1_5', label: 'TFMX 1.5', modlandFormat: 'TFMX', modlandSong: SONG },
    { formatKey: 'agi', label: 'Sierra AGI' },
  ],
};

describe('jukebox rows without a song', { timeout: 60000 }, () => {
  let searches: string[];
  beforeEach(() => {
    searches = [];
    vi.mocked(openSong).mockClear();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(String(url), 'http://localhost');
      if (u.pathname === '/data/songs/index.json') return new Response(JSON.stringify(INDEX));
      // A song whose file name matches the filter "a" used below.
      if (u.pathname === '/data/songs/files.json') return new Response(JSON.stringify({ files: [['/data/songs/ahx/agi theme.ahx', 'ahx']] }));
      if (u.pathname.endsWith('/modland/search')) {
        searches.push(u.searchParams.get('format') ?? '');
        return new Response(JSON.stringify({ results: [{ filename: 'x.axs', full_path: 'pub/modules/AXS/x.axs' }] }));
      }
      // The tracker holds a verdict for the row that has no song.
      if (u.pathname.includes('/get-data')) return new Response(JSON.stringify({ 'modland-agi': { status: 'silent', notes: 'old verdict' } }));
      return new Response('{}');
    }));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const open = async () => {
    const view = render(<JukeboxPanel onClose={() => {}} />);
    await view.findAllByText(/Sierra AGI/);
    const list = view.container.querySelector('[data-captures-typing]') as HTMLElement;
    const lines = () => [...list.children].map((e) => e.querySelector('span')?.textContent ?? e.textContent);
    // Looked up in the list: the detail line below it repeats the selected row's name.
    const line = (name: RegExp) => within(list).getByText(name);
    const button = (name: string) => [...view.container.querySelectorAll('button')].find((b) => b.textContent === name);
    return { ...view, list, lines, line, button };
  };

  it('lists them last under their own heading, also when a file name matches the filter', async () => {
    const { list, lines } = await open();
    expect(lines()).toEqual(['ahx', 'AXS  (Modland)', 'TFMX 1.5  (Modland)', 'No song available', 'ANSI Music', 'Sierra AGI']);
    for (const key of 'agi') fireEvent.keyDown(list, { key });
    await waitFor(() => expect(lines()).toEqual(['ahx/agi theme.ahx', 'No song available', 'Sierra AGI']));
  });

  it('offers no Play for them, opens nothing, and keeps their verdict', async () => {
    const { findByText, line, findByTitle, button } = await open();
    expect(button('Play')).toBeDefined();
    fireEvent.click(line(/^Sierra AGI/));
    expect(button('Play')).toBeUndefined();
    expect(button('Next Song')).toBeUndefined();
    fireEvent.doubleClick(line(/^Sierra AGI/));
    await findByText('No song available for Sierra AGI');
    expect(openSong).not.toHaveBeenCalled();
    expect(searches).toEqual([]);
    await findByTitle('old verdict');
  });

  it('plays a mapped row, and a row with a named song opens exactly that song', async () => {
    const { line } = await open();
    fireEvent.click(line(/AXS/));
    fireEvent.doubleClick(line(/AXS/));
    await waitFor(() => expect(openSong).toHaveBeenLastCalledWith({ kind: 'modland', path: 'pub/modules/AXS/x.axs' }, { origin: 'jukebox' }));
    fireEvent.click(line(/TFMX 1.5/));
    fireEvent.doubleClick(line(/TFMX 1.5/));
    await waitFor(() => expect(openSong).toHaveBeenLastCalledWith({ kind: 'modland', path: SONG }, { origin: 'jukebox' }));
    expect(searches).toEqual(['AXS']);
  });

  it('does not move on to a row without a song after Good', async () => {
    const { line, findByText, container, button } = await open();
    fireEvent.click(line(/TFMX 1.5/));
    fireEvent.click(button('Good')!);
    await findByText(/TFMX 1.5 .*: /);
    expect(container.querySelector('[data-selected="true"]')?.textContent).toContain('TFMX 1.5');
  });

  it('counts the three kinds of format in the header', async () => {
    const { getByText } = await open();
    getByText('1 local · 2 through Modland · 2 without a song');
  });
});
