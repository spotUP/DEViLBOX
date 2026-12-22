/**
 * SHARE-SAVE-BACK: changes sent back to a shared song were only looked for once, at page load, and
 * never announced. The author must be told while the app is open and at the next start, and taking the
 * changes in must not damage another open song or delete the sent version.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MergeSong } from '@/lib/share/shareMerge';
import { packShare } from '@/lib/share/shareContainer';

const song = (notes: number[]): MergeSong => ({
  patterns: [{ id: 'p', name: 'p', length: notes.length, channels: [{ rows: notes.map((note) => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0 })) }] }],
  order: [0], instruments: [],
}) as unknown as MergeSong;

const server = { replies: [] as { id: string; size: number; createdAt: number }[], down: false, deleted: [] as string[] };
const BASE = song([1, 2, 3, 4]);
const THEIRS = song([1, 2, 3, 9]);
let open = song([1, 2, 3, 4]);
const packed = (name: string) => packShare({ name, bytes: new Uint8Array([1]), companions: [] });
const openSharedSong = vi.fn(async (_s: { name: string }) => {});

vi.mock('@/lib/share/shareApi', () => ({
  listReplies: async () => { if (server.down) throw new Error('down'); return server.replies; },
  downloadShare: async () => packed('base.mod'),
  downloadReply: async () => packed('theirs.mod'),
  dismissReply: async (_s: string, id: string) => { server.deleted.push(id); },
}));
vi.mock('@/lib/share/shareService', () => ({
  ownerKeys: () => ({ share001: 'key' }),
  currentSong: async () => ({ song: { name: 'mine.mod', bytes: new Uint8Array([1]), companions: [] }, warnings: [] }),
  openSharedSong: (s: { name: string }) => openSharedSong(s),
}));
vi.mock('@/lib/song/openSong', () => ({
  openDeckTrack: async ({ name }: { name: string }) => {
    const s = name === 'base.mod' ? BASE : name === 'theirs.mod' ? THEIRS : open;
    return { song: { patterns: s.patterns, songPositions: s.order, instruments: s.instruments } };
  },
}));
const multiPatternEdit = vi.fn();
vi.mock('@stores/useTrackerStore', () => ({ useTrackerStore: { getState: () => ({ multiPatternEdit }) } }));
vi.mock('@stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: [] }) } }));

/** A fresh page load: module state gone, localStorage kept. */
async function startApp() {
  vi.resetModules();
  const inbox = await import('@/lib/share/shareInbox');
  const { useNotificationStore } = await import('@stores/useNotificationStore');
  return { inbox, toasts: () => useNotificationStore.getState().notifications.filter((n) => n.action?.label === 'Review Changes') };
}
const reply = (id: string) => ({ id, size: 1, createdAt: 1 });

describe('changes sent back to a shared song', () => {
  let stop: (() => void) | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    Object.assign(server, { replies: [], down: false, deleted: [] });
    open = song([1, 2, 3, 4]);
    openSharedSong.mockClear(); multiPatternEdit.mockClear();
  });
  afterEach(() => { stop?.(); stop = undefined; vi.useRealTimers(); });

  it('are announced while the app is open, once, and stay listed when the server is down', async () => {
    const { inbox, toasts } = await startApp();
    stop = inbox.watchShareInbox();
    await vi.advanceTimersByTimeAsync(0);
    expect(toasts()).toHaveLength(0);
    server.replies = [reply('r1')];
    await vi.advanceTimersByTimeAsync(inbox.SHARE_INBOX_POLL_MS);
    expect(toasts()).toHaveLength(1);
    server.down = true;
    await vi.advanceTimersByTimeAsync(inbox.SHARE_INBOX_POLL_MS * 2);
    expect(toasts()).toHaveLength(1);
    expect(inbox.useShareInboxStore.getState().waiting.map((r) => r.replyId)).toEqual(['r1']);
  });

  it('are announced at the next start until handled, and merging keeps the sent version on the server', async () => {
    server.replies = [reply('r1')];
    let app = await startApp();
    await app.inbox.refreshShareInbox();
    expect(app.toasts()).toHaveLength(1);
    app = await startApp();
    await app.inbox.refreshShareInbox();
    expect(app.toasts()).toHaveLength(1);

    await app.inbox.reviewNextReply();
    expect(app.toasts()).toHaveLength(0);
    expect(app.inbox.useShareInboxStore.getState().review).toMatchObject({ appliedFromTheirs: 1, conflicts: [] });
    await app.inbox.applyReview();
    expect(multiPatternEdit).toHaveBeenCalledTimes(1);
    expect(server.deleted).toEqual([]);

    app = await startApp();
    await app.inbox.refreshShareInbox();
    expect(app.toasts()).toHaveLength(0);
    expect(app.inbox.useShareInboxStore.getState().waiting).toHaveLength(1); // still reachable from the toolbar
  });

  it('are never merged into another open song, but can be opened whole', async () => {
    server.replies = [reply('r1')];
    open = song([50, 51, 52, 53]);
    const { inbox } = await startApp();
    await inbox.refreshShareInbox();
    await inbox.reviewNextReply();
    expect(inbox.useShareInboxStore.getState().review?.merge).toBeNull();
    await inbox.applyReview();
    expect(multiPatternEdit).not.toHaveBeenCalled();
    expect(openSharedSong).not.toHaveBeenCalled(); // nothing replaces the open song before the click
    await inbox.openTheirVersion();
    expect(openSharedSong.mock.calls[0][0].name).toBe('theirs.mod');
    expect(server.deleted).toEqual([]);
  });

  it('are deleted from the server only on the author\'s own click', async () => {
    server.replies = [reply('r1')];
    const { inbox } = await startApp();
    await inbox.refreshShareInbox();
    await inbox.reviewNextReply();
    await inbox.deleteReply();
    expect(server.deleted).toEqual(['r1']);
    expect(inbox.useShareInboxStore.getState().waiting).toEqual([]);
  });
});
