import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const openSong = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/song/openSong', () => ({ openSong }));
vi.mock('@/stores/useUIStore', () => ({ useUIStore: { getState: () => ({}) } }));
vi.mock('@/stores/useSpeechActivityStore', () => ({ useSpeechActivityStore: { getState: () => ({}) } }));

import { TOUR_SONGS, loadTrackerSong } from '../tourScript';

describe('tour songs', () => {
  beforeEach(() => {
    openSong.mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(4))));
  });

  it('every song the tour loads exists under public/ (303 demo failed to load)', () => {
    for (const path of Object.values(TOUR_SONGS)) {
      expect(existsSync(join(process.cwd(), 'public', path)), path).toBe(true);
    }
  });

  it('a tour load never starts playback itself (music kept playing behind the sample editor)', async () => {
    await loadTrackerSong(TOUR_SONGS.sampleMod);
    expect(openSong).toHaveBeenCalledTimes(1);
    expect(openSong.mock.calls[0]).toEqual([expect.anything(), { origin: 'tour', start: false }]);
  });
});
