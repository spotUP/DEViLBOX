/** The link a share makes, the address after opening one, and which file is shared. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packShare, unpackShare } from '../shareContainer';

const m = vi.hoisted(() => ({ fail: false, size: 4, native: false, holds: true, uploads: [] as { container: Uint8Array; title: string }[], name: 'Twin Solder' }));

vi.mock('@stores/useProjectStore', () => ({ useProjectStore: { getState: () => ({ metadata: { name: m.name } }) } }));
vi.mock('@/lib/song/songLifecycle', () => ({ currentSongGeneration: () => 1 }));
vi.mock('@/lib/song/snapshotSong', () => ({ dubSnapshot: () => undefined }));
vi.mock('@lib/song/openSong', () => ({ openSong: async () => ({ ok: true }) }));
vi.mock('@lib/export/moduleExportService', () => ({
  nativeExportAvailableForLiveSong: async () => m.native,
  nativeFileHoldsLiveSong: async () => m.holds,
  exportNativeFile: async () => ({ filename: 'x.seq', data: new Uint8Array(4), warnings: [] }),
}));
vi.mock('@lib/export/exporters', () => ({
  songDbxBytes: () => ({ filename: 'x.dbx', bytes: new Uint8Array(m.size).map((_, i) => (i * i * 7919 >>> 5) & 255) }),
}));
vi.mock('../shareApi', () => ({
  uploadShare: async (container: Uint8Array, title: string) => {
    if (m.fail) throw new Error('offline');
    m.uploads.push({ container, title });
    return { id: 'AbC123xy', ownerKey: 'k' };
  },
  downloadShare: async () => packShare({ name: 'a.mod', bytes: new Uint8Array(4), companions: [] }),
}));

const { buildShareLink, canSendBack, openShareHash } = await import('../shareService');

describe('making a share link', () => {
  beforeEach(() => { Object.assign(m, { fail: false, size: 4, native: false, holds: true, uploads: [], name: 'Twin Solder' }); });

  it('is short and names the song when the upload works, also for a small song', async () => {
    const { link, warnings } = await buildShareLink();
    expect(link).toMatch(/\/s\/twin-solder-AbC123xy$/);
    expect(link).not.toContain('#');
    expect(warnings).toEqual([]);
    expect(m.uploads[0].title).toBe('Twin Solder');
  });

  it('drops a file extension from the name, and only that', async () => {
    const links: string[] = [];
    for (const name of ['Twin Solder.XM', 'mod.title', 'Mix v1.5', '']) {
      m.name = name;
      links.push((await buildShareLink()).link.replace(/^.*\/s\//, ''));
    }
    expect(links).toEqual(['twin-solder-AbC123xy', 'mod-title-AbC123xy', 'mix-v1-5-AbC123xy', 'x-AbC123xy']);
  });

  it('carries a small song in the link, with a warning, when the upload fails', async () => {
    m.fail = true;
    const { link, warnings } = await buildShareLink();
    expect(link).toMatch(/\/#share=z1\.[A-Za-z0-9_-]+$/);
    expect(warnings.join()).toContain('offline');
  });

  it('fails with the reason when the upload fails and the song does not fit in a link', async () => {
    Object.assign(m, { fail: true, size: 100_000 });
    await expect(buildShareLink()).rejects.toThrow('offline');
  });

  it('shares the project file when the native file cannot hold the song (TD-3 .seq, MIDI)', async () => {
    m.native = true;
    await buildShareLink();
    m.holds = false;
    await buildShareLink();
    expect(m.uploads.map((u) => unpackShare(u.container).name)).toEqual(['x.seq', 'x.dbx']);
  });
});

describe('opening a /s/ link', () => {
  it("puts the address back to '/', keeps the query, and allows Send Changes Back", async () => {
    window.history.replaceState({}, '', '/s/twin-solder-AbC123xy?quiet');
    expect(await openShareHash(window.location.href)).toBe(true);
    expect(window.location.pathname + window.location.search).toBe('/?quiet');
    expect(canSendBack()).toBe(true);
  });
});
