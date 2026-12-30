/**
 * The Playlist Manager on a phone is one page with the playlist chosen at the top (owner 2026-12-30, choice B),
 * and every function of the desktop dialog can be reached on it without a right click, a drag or a key:
 * import, new, rename, copy, delete, private/public, export, undo, reorder, cut/copy/paste, sort, online
 * search and the public playlists. The page is drawn by the dialog's own component, so stores and logic are one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DJPlaylistModal } from '../DJPlaylistModal';
import { DJModlandBrowser } from '../DJModlandBrowser';
import { DJPlaylistPhonePage, PhoneMenuSheet, type DJPlaylistPhonePageProps } from '../DJPlaylistPhonePage';
import { useDJPlaylistStore, type PlaylistTrack } from '@/stores/useDJPlaylistStore';

const track = (n: number): PlaylistTrack => ({ id: `t-${n}`, fileName: `song${n}.mod`, trackName: `Song ${n}`, author: `Author ${n}`, format: 'MOD', bpm: 120 + n, duration: 100 + n, addedAt: 1 });
const SUMMARIES = [{ id: 'playlist-pub-1', name: 'Served list', trackCount: 3, revision: 'r' }];
const FULL = { id: 'playlist-pub-1', name: 'Served list', createdAt: 1, updatedAt: 1, tracks: [track(9)] };

const rows = () => [...document.querySelectorAll('[data-phone-menu-sheet] [data-menu-row]')].map((el) => el.getAttribute('data-menu-row'));
const row = (id: string) => document.querySelector(`[data-phone-menu-sheet] [data-menu-row="${id}"]`) as HTMLElement;

describe('Playlist Manager as a phone page: the dialog\'s functions', () => {
  let first = '';
  let second = '';

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = /\/hip\/playlists\/[^/?]+$/.test(url) ? FULL : /\/hip\/playlists$/.test(url) ? SUMMARIES : { playlists: [] };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));
    useDJPlaylistStore.setState({ playlists: [], activePlaylistId: null, publicPlaylists: [], selectedTrackIndices: [], focusedTrackIndex: -1 });
    const s = useDJPlaylistStore.getState();
    first = s.createPlaylist('Friday');
    second = s.createPlaylist('Chip night');
    useDJPlaylistStore.getState().addTracks(first, [track(1), track(2), track(3)]);
    useDJPlaylistStore.getState().setActivePlaylist(first);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is the page, not the two-column dialog', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    expect(document.querySelector('[data-playlist-phone-page]')).toBeTruthy();
    expect(screen.queryByText('Playlist Manager')).toBeNull();
    expect(screen.queryByTestId('public-playlists')).toBeNull();
  });

  it('the desktop dialog is unchanged without the page flag', () => {
    render(<DJPlaylistModal isOpen onClose={() => {}} />);
    expect(document.querySelector('[data-playlist-phone-page]')).toBeNull();
    expect(screen.getByText('Playlist Manager')).toBeTruthy();
  });

  it('the three dots hold new, import, rename, copy, export, private/public, undo, redo, mark all and delete', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('Playlist actions'));
    for (const id of ['new', 'import', 'rename', 'duplicate', 'export-json', 'export-m3u', 'toggle-visibility', 'undo', 'redo', 'select-all', 'invert', 'delete']) {
      expect(rows(), id).toContain(id);
    }
  });

  it('New makes a playlist with the chosen name', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('Playlist actions'));
    fireEvent.click(row('new'));
    fireEvent.change(screen.getByLabelText('Name of the new playlist'), { target: { value: 'Dub techno' } });
    fireEvent.click(screen.getByText('Create'));
    expect(useDJPlaylistStore.getState().playlists.map((p) => p.name)).toContain('Dub techno');
  });

  it('Rename renames the playlist at the top', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('Playlist actions'));
    fireEvent.click(row('rename'));
    fireEvent.change(screen.getByLabelText('Playlist name'), { target: { value: 'Saturday' } });
    fireEvent.click(screen.getByText('Rename'));
    expect(useDJPlaylistStore.getState().playlists.find((p) => p.id === first)?.name).toBe('Saturday');
  });

  it('Copy makes a second playlist with the same tracks', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText('Playlist actions'));
    fireEvent.click(row('duplicate'));
    const lists = useDJPlaylistStore.getState().playlists;
    expect(lists).toHaveLength(3);
    expect(lists.filter((p) => p.tracks.length === 3)).toHaveLength(2);
  });

  it('Sort by name reorders the tracks', () => {
    useDJPlaylistStore.setState((s) => ({ playlists: s.playlists.map((p) => p.id === first ? { ...p, tracks: [track(3), track(1), track(2)] } : p) }));
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByText('Sort'));
    fireEvent.click(row('sort-name'));
    expect(useDJPlaylistStore.getState().playlists.find((p) => p.id === first)?.tracks.map((t) => t.trackName)).toEqual(['Song 1', 'Song 2', 'Song 3']);
  });

  it('the bar of a marked track moves it, and cuts and pastes it', async () => {
    useDJPlaylistStore.setState({ selectedTrackIndices: [2], focusedTrackIndex: 2 });
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    const names = () => useDJPlaylistStore.getState().playlists.find((p) => p.id === first)!.tracks.map((t) => t.trackName);

    fireEvent.click(screen.getByLabelText('Move up'));
    expect(names()).toEqual(['Song 1', 'Song 3', 'Song 2']);

    useDJPlaylistStore.setState({ selectedTrackIndices: [0], focusedTrackIndex: 0 });
    await waitFor(() => expect((screen.getByText('Cut') as HTMLButtonElement).closest('button')!.disabled).toBe(false));
    fireEvent.click(screen.getByText('Cut'));
    expect(names()).toEqual(['Song 3', 'Song 2']);

    useDJPlaylistStore.setState({ focusedTrackIndex: 1 });
    fireEvent.click(await screen.findByText('Paste 1'));
    expect(names()).toEqual(['Song 3', 'Song 2', 'Song 1']);
  });

  it('More holds the desktop\'s right-click menu: decks, move and copy to another playlist, edit, remove', () => {
    useDJPlaylistStore.setState({ selectedTrackIndices: [1], focusedTrackIndex: 1 });
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByText('More'));
    for (const id of ['preview', 'mix-now', 'fx-preset', 'play-from-here', 'load-1', 'load-2', 'move-up', 'move-down', 'move-to', 'copy-to', 'edit-info', 'mark-bad', 'remove']) {
      expect(rows(), id).toContain(id);
    }
    // "Copy to" opens its list of playlists in the same sheet
    fireEvent.click(row('copy-to'));
    fireEvent.click(screen.getByText('Chip night', { selector: '[data-menu-row] *' }));
    expect(useDJPlaylistStore.getState().playlists.find((p) => p.id === second)?.tracks.map((t) => t.trackName)).toEqual(['Song 2']);
  });

  it('the Public tab lists the server\'s playlists and opens one read only', async () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Public 1' }));
    fireEvent.click(screen.getByText('Served list'));
    await waitFor(() => expect(useDJPlaylistStore.getState().publicPlaylists.map((p) => p.id)).toEqual(['playlist-pub-1']));
    // Read only: nothing to add to, and the menu offers the copy to one's own playlists
    await waitFor(() => expect((screen.getByText('Add').closest('button') as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByLabelText('Playlist actions'));
    expect(rows()).toContain('copy-public');
    expect(rows()).not.toContain('delete');
  });

  it('the Online search tab is on the page', () => {
    render(<DJPlaylistModal isOpen page onClose={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Online search' }));
    expect(document.querySelector('[data-playlist-online]')).toBeTruthy();
  });
});

describe('Playlist phone page: its place and its words', () => {
  const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/dj', name), 'utf-8');

  it('starts at the measured lower edge of the DJ bar, not at a fixed number', () => {
    // With top: 53 under a 49 px bar a strip of the deck showed between the bar and the page.
    const view = read('DJView.tsx');
    const frame = view.slice(view.indexOf('const PlaylistPageFrame'), view.indexOf('export const DJView'));
    expect(frame).toContain("querySelector<HTMLElement>('[data-upright-dj-bar]')");
    expect(frame).toContain('bar.offsetTop + bar.offsetHeight');
    expect(frame).not.toMatch(/top: (upright \? )?\d/);
    expect(view).toMatch(/<PlaylistPageFrame>\s*<DJPlaylistModal isOpen page/);
  });

  it('the Online search heading is plain and "Separate all stems" carries no sign', () => {
    render(<DJModlandBrowser variant="fullHeight" />);
    const heading = document.querySelector('[data-online-heading]') as HTMLElement;
    expect(heading.textContent?.trim()).toBe('Online');
    expect(heading.className).not.toMatch(/uppercase|tracking-|font-bold|font-mono/);
    cleanup();
    const modal = read('DJPlaylistModal.tsx');
    const item = modal.slice(modal.indexOf("id: 'separate-stems'"), modal.indexOf("id: 'separate-stems'") + 200);
    expect(item).toContain("label: 'Separate all stems'");
    expect(item).not.toContain('\u2702');
  });

  it('stem signs and Smart Mix come from the icon set, not from sign characters', () => {
    // Scissors, gear, hourglass and sparkles as characters are drawn by the emoji font on a phone.
    const modal = read('DJPlaylistModal.tsx');
    for (const sign of ['\u2702', '\u2699', '\u23F3', '\u2728']) expect(modal).not.toContain(sign);
    const table = modal.slice(modal.indexOf('const STEM_STATUS_BADGE'), modal.indexOf('const StemStatusBadge'));
    for (const status of ['cached', 'separating', 'queued', 'failed']) {
      expect(table).toMatch(new RegExp(`${status}:\\s*\\{ Icon: [A-Z]\\w*,`));
    }
    expect(table).not.toContain('label:');
    const stems = modal.slice(modal.indexOf('{/* Stem separation button */}'), modal.indexOf('{/* Stem separation button */}') + 500);
    expect(stems).toContain('icon={<Scissors');
    expect(stems).toMatch(/>\s*Stems\s*<\/Button>/);
  });

  it('the desktop dialog draws no sign as a character: played, bad, now playing, up next, Broken first, Preview, cached', () => {
    const modal = read('DJPlaylistModal.tsx');
    // Rendered text only: comments keep their ruled lines, shortcut hints keep their key signs.
    const rendered = modal
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    for (const sign of ['\u2717', '\u2713', '\u25B6', '\u25B8']) expect(rendered).not.toContain(sign);
    for (const status of ['bad', 'played', 'now-playing', 'up-next']) {
      const at = modal.indexOf(`data-row-status="${status}"`);
      expect(at).toBeGreaterThan(-1);
      expect(modal.slice(at, at + 330)).toMatch(/<(X|Check|Play|ChevronRight) size=\{18\}/);
    }
    expect(modal).toMatch(/<X size=\{11\} aria-hidden="true" \/> Broken first/);
    expect(modal).toMatch(/<Play size=\{10\} aria-hidden="true" \/> Preview:/);
    expect(modal).toMatch(/uncachedCount === 0 && <Check size=\{11\}/);
  });
});

describe('Playlist phone page: track rows', () => {
  afterEach(cleanup);

  const props = (over: Partial<DJPlaylistPhonePageProps>): DJPlaylistPhonePageProps => ({
    playlists: [{ id: 'a', name: 'Friday', trackCount: 2 }], publicPlaylists: [], activePlaylistId: 'a', activeName: 'Friday', readOnly: false,
    onSelectPlaylist: () => {}, tab: 'tracks', onTab: () => {}, summary: '2 tracks', search: '', onSearch: () => {}, onSort: () => {},
    onAdd: () => {}, addDisabled: false, playlistMenu: [], rename: null, creating: null,
    tracks: [track(1), track(2)], rows: [{ index: 0, start: 0, size: 56 }, { index: 1, start: 56, size: 56 }], totalHeight: 112,
    scrollRef: { current: null }, realIndex: (i) => i, selected: new Set(), detailOf: (t) => `${t.author} · ${t.bpm} BPM`,
    onTapTrack: () => {}, onLoad: () => {}, thirdDeck: false, loadingIndex: null, emptyText: 'none',
    canMove: true, onMove: () => {}, onCut: () => {}, onCopy: () => {}, onPaste: () => {}, clipboardCount: 0,
    onClearSelection: () => {}, trackMenu: [], onOpenTrackMenu: () => {}, onlineSearch: null, onClose: () => {},
    ...over,
  });

  it('a row has two lines and a button for each deck; a tap marks it', () => {
    const onTapTrack = vi.fn();
    const onLoad = vi.fn();
    render(<DJPlaylistPhonePage {...props({ onTapTrack, onLoad, thirdDeck: true })} />);
    const second = document.querySelector('[data-track-index="1"]') as HTMLElement;
    expect(second.textContent).toContain('Song 2');
    expect(second.textContent).toContain('Author 2 · 122 BPM');
    fireEvent.click(second.querySelector('[data-track-tap]')!);
    expect(onTapTrack).toHaveBeenCalledWith(1);
    fireEvent.click(second.querySelector('[aria-label="Load to deck 3"]')!);
    expect(onLoad).toHaveBeenCalledWith(expect.objectContaining({ trackName: 'Song 2' }), 'C', 1);
    expect(document.querySelectorAll('[aria-label^="Load to deck"]')).toHaveLength(6);
  });

  it('no bar while nothing is marked and the clipboard is empty; no moving while the list is filtered', () => {
    const { rerender } = render(<DJPlaylistPhonePage {...props({})} />);
    expect(document.querySelector('[data-playlist-selection]')).toBeNull();
    rerender(<DJPlaylistPhonePage {...props({ selected: new Set([0]), canMove: false })} />);
    expect((screen.getByLabelText('Move up') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText('Cut').closest('button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('a read-only playlist offers Copy and More, not Cut, Paste or moving', () => {
    render(<DJPlaylistPhonePage {...props({ readOnly: true, selected: new Set([0]) })} />);
    expect(screen.queryByText('Cut')).toBeNull();
    expect(screen.queryByLabelText('Move up')).toBeNull();
    expect(screen.getByText('Copy')).toBeTruthy();
    expect(screen.getByText('More')).toBeTruthy();
  });

  it('the menu sheet opens a submenu in place and goes back', () => {
    const pick = vi.fn();
    render(<PhoneMenuSheet title="Track" onClose={() => {}} items={[
      { id: 'one', label: 'One' },
      { id: 'more', label: 'Presets', submenu: [{ id: 'p1', label: 'Preset 1', onClick: pick }] },
    ]} />);
    expect(rows()).toEqual(['one', 'more']);
    fireEvent.click(row('more'));
    expect(rows()).toEqual(['p1']);
    fireEvent.click(document.querySelector('[data-menu-back]')!);
    expect(rows()).toEqual(['one', 'more']);
    fireEvent.click(row('more'));
    fireEvent.click(row('p1'));
    expect(pick).toHaveBeenCalledTimes(1);
  });
});
