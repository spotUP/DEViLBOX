/**
 * A UADE deck render stops at the song length the audacious-uade-tools
 * database gives, never at the 600 s ceiling a forever-looping song used to
 * reach. Real song: public/data/songs/future-composer-1.4/anthrox.fc; the
 * response below is what the local server returns for its hash (41.04 s).
 * Only the network is mocked.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { songdbCapSeconds } from '../songLength';

const bytes = readFileSync('public/data/songs/future-composer-1.4/anthrox.fc');
const song = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
const anthrox = {
  found: true, format: 'FutureComposer 1.4', channels: null, authors: [], publishers: ['Anthrox'],
  album: 'Another Hot Import', year: '1991', subsongs: [{ duration_ms: 41040, flags: 'p' }],
};

function serve(body: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => ({ ok: true, json: async () => body }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('UADE deck render length from the song length database', () => {
  it('caps a full render at the database length of the real song', async () => {
    const fetchMock = serve(anthrox);
    expect(await songdbCapSeconds(song, 0, undefined)).toBeCloseTo(41.04, 2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/songdb/lookup?hash=99feb2396365');
  });

  it('keeps a shorter preview cap', async () => {
    serve(anthrox);
    expect(await songdbCapSeconds(song, 0, 30)).toBe(30);
  });

  it('leaves the cap alone when the song is unknown, has length 0, or is another subsong', async () => {
    serve({ found: false });
    expect(await songdbCapSeconds(song, 0, undefined)).toBeUndefined();
    serve({ ...anthrox, subsongs: [{ duration_ms: 0, flags: 'n' }, { duration_ms: 80420, flags: 'l' }] });
    expect(await songdbCapSeconds(song, 0, 600)).toBe(600);
    serve(anthrox);
    expect(await songdbCapSeconds(song, 2, 600)).toBe(600);
  });

  it('leaves the cap alone when the server is offline or never answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await songdbCapSeconds(song, 0, 600)).toBe(600);
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const pending = songdbCapSeconds(song, 0, 600);
    await vi.advanceTimersByTimeAsync(1600);
    expect(await pending).toBe(600);
  });
});
