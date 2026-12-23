/**
 * The file dialog's demo songs. The manifest kept only files ending in a fixed list of extensions, so songs that carry
 * their format as a name prefix (MAX.x, mdat.x) and whole folders (maximum-effect) were missing (2026-12-19).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { basename, join } from 'path';
import { SONGS_ROOT, holdsNoSong, isOpenable, songFolders, songGroups } from '../../../../scripts/lib/demoSongs';
import { gatherCompanions, resetCompanionIndexCache } from '../../import/companionFetch';
import { demoSongEntries } from '../demoSongEntries';

/** The song names the manifest generator lists for one folder under public/data/songs (.seq: TD-3 patterns, outside the registry). */
const songsIn = (folder: string): string[] =>
  songGroups([folder]).flatMap((g) => g.files).filter((f) => isOpenable(f, new Set(['.seq']))).map((f) => basename(f.path));

/** What the dialog shows of the raw server listing, with and without the manifest naming the songs. */
function shownIn(folder: string, manifest: string[]): string[] {
  const raw = readdirSync(join(SONGS_ROOT, folder), { withFileTypes: true }).map((d) => ({ name: d.name, isDirectory: d.isDirectory() }));
  return demoSongEntries(raw, folder, (e) => manifest.includes(e.name)).filter((e) => !e.isDirectory).map((e) => e.name);
}

describe('demo songs in the file dialog', () => {
  it.each(['maximum-effect', 'tfmx', 'ahx', 'fred-gray', 'ben-daglish', 'david-whittaker', 'custommade', 'speedy-system'])(
    '%s lists songs', (folder) => { expect(songsIn(folder).length).toBeGreaterThan(0); });

  it('every folder in git lists a song, except the ones no player opens', () => {
    const notInGit = new Set(['nsf', 'test-songs']); // 20k local files
    const empty = songFolders().filter((f) => !notInGit.has(f) && songsIn(f).length === 0);
    // Ace Tracker (Atari Falcon) and Karl Morton have no player; mike-davies holds a text file only.
    expect(empty.filter((f) => !['ace-tracker', 'karl-morton', 'mike-davies'].includes(f))).toEqual([]);
  }, 120_000);

  it('lists MAX.* and not its SMP.* samples, from the manifest and from the server listing', () => {
    const songs = songsIn('maximum-effect');
    for (const names of [songs, shownIn('maximum-effect', songs), shownIn('maximum-effect', [])]) {
      expect(names.filter((n) => n.startsWith('MAX.')).length).toBeGreaterThanOrEqual(14);
      expect(names.filter((n) => !n.startsWith('MAX.'))).toEqual([]);
    }
  });

  it('shows songs that need a companion when only the manifest is known (no server listing)', () => {
    for (const folder of ['jason-page', 'infogrames', 'kris-hatlelid']) {
      const songs = songsIn(folder);
      expect(songs.length, folder).toBeGreaterThan(0);
      expect(demoSongEntries(songs.map((name) => ({ name, isDirectory: false })), folder, () => true).map((e) => e.name), folder).toEqual(songs);
    }
  });

  it('does not show a text file the server lists', () => {
    expect(shownIn('mike-davies', [])).toEqual([]);
  });
});

/** The jukebox listed 10 rows of tools, ROMs, archives and instrument banks that no format claims (owner, 2026-12-20: hide them). */
describe('jukebox rows no format claims', () => {
  const { entries } = JSON.parse(readFileSync(join(SONGS_ROOT, 'index.json'), 'utf8')) as {
    entries: Array<{ id: string; formatKey: string | null; files: string[] }>;
  };
  const unnamed = entries.filter((e) => e.formatKey === null);

  it('lists no tool, ROM or archive', () => {
    // nsf is a local folder that is not in git, so its files are only checked where they exist.
    const files = unnamed.flatMap((e) => e.files).map((f) => join(process.cwd(), 'public', f)).filter((f) => existsSync(f));
    expect(files.filter(holdsNoSong)).toEqual([]);
    expect(entries.map((e) => e.id).filter((id) => /^(sonix-(tools|miscellaneous)|nsf-(NSFID|WAV Files|NSF Players))/.test(id))).toEqual([]);
  });

  it('keeps the rows that hold real songs', () => {
    expect(unnamed.map((e) => e.id)).toEqual(expect.arrayContaining(['ace-tracker']));
  });

  it('tells a tool from a song by its contents', () => {
    const tools = readdirSync(join(SONGS_ROOT, 'sonix/tools')).filter((n) => !n.startsWith('.')).map((n) => join(SONGS_ROOT, 'sonix/tools', n));
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.filter((f) => !holdsNoSong(f))).toEqual([]);
    expect(holdsNoSong(join(SONGS_ROOT, 'ace-tracker/tiny.am'))).toBe(false);
  });
});

describe('companions left out of the list are still fetched for their song', () => {
  beforeEach(() => {
    resetCompanionIndexCache();
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = decodeURIComponent(String(input));
      const local = join(process.cwd(), 'public', url);
      return url.startsWith('/data/') && existsSync(local) ? new Response(readFileSync(local)) : new Response('not found', { status: 404 });
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('TFMX: smpl.* for mdat.*', async () => {
    expect(songsIn('tfmx')).not.toContain('smpl.hbtitle');
    expect([...(await gatherCompanions('mdat.hbtitle', 'songs/tfmx/', undefined)).keys()]).toContain('smpl.hbtitle');
  });

  it('Maximum Effect: every MAX.* finds its SMP.*', async () => {
    for (const song of songsIn('maximum-effect')) {
      const found = await gatherCompanions(song, 'songs/maximum-effect/', undefined);
      expect([...found.keys()].some((n) => n.startsWith('SMP.')), song).toBe(true);
    }
  });
});
