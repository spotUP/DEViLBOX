/**
 * SHARE-REVIEW-DIFF: several replies waiting are applied with one click as one undo step, oldest
 * first; a reply to another song than the open one is never written into it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellMarks, channelWindow, changePlace, mergeReplies, type MergeSong } from '../shareMerge';
import { packShare } from '../shareContainer';

const song = (notes: number[]): MergeSong => ({
  patterns: [{ id: 'p', name: 'p', length: notes.length, channels: [{ rows: notes.map((note) => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0 })) }] }],
  order: [0], instruments: [],
}) as unknown as MergeSong;
const notes = (s: { patterns: MergeSong['patterns'] }) => s.patterns[0].channels[0].rows.map((c) => c.note);

describe('mergeReplies', () => {
  const base = song([1, 2, 3, 4]);

  it('lets the later reply win where two replies changed the same cell, without asking', () => {
    const r = mergeReplies(base, [{ base, replies: [song([7, 2, 3, 4]), song([8, 2, 5, 4])] }]);
    expect(notes(r.merged)).toEqual([8, 2, 5, 4]);
    expect(r.conflicts).toEqual([]);
  });

  it('asks once about a clash with the own edit, keeps mine unpicked and takes theirs when picked', () => {
    const mine = song([6, 2, 3, 4]);
    const groups = [{ base, replies: [song([7, 2, 3, 4]), song([8, 2, 3, 9])] }];
    const r = mergeReplies(mine, groups);
    expect(r.conflicts.map((c) => c.key)).toEqual(['cell:0:0:0']);
    expect(notes(r.merged)).toEqual([6, 2, 3, 9]);
    expect(notes(mergeReplies(mine, groups, new Map([['cell:0:0:0', 'theirs' as const]])).merged)).toEqual([8, 2, 3, 9]);
  });

  it('names every changed cell, and where it sits in the song', () => {
    const r = mergeReplies(song([6, 2, 3, 4]), [{ base, replies: [song([7, 2, 5, 4]), song([1, 2, 3, 9])] }]);
    expect(r.changes.map((c) => [c.key, c.clash])).toEqual([['cell:0:0:0', true], ['cell:0:0:2', false], ['cell:0:0:3', false]]);
    expect(cellMarks(r.changes, 0)).toEqual([{ row: 0, channel: 0, clash: true }, { row: 2, channel: 0, clash: false }, { row: 3, channel: 0, clash: false }]);
    expect(cellMarks(r.changes, 1)).toEqual([]);
    expect(changePlace(r.changes[1], [3, 0])).toBe('Pattern 0, channel 1, row 2, song position 1');
  });
});

describe('channelWindow', () => {
  it('shows every channel of a small song and a window around the change in a wide one', () => {
    expect(channelWindow(4, 2, 8)).toMatchObject({ first: 0, last: 3 });
    expect(channelWindow(32, 20, 8)).toMatchObject({ first: 16, last: 23 });
    expect(channelWindow(32, 31, 8).mask.filter(Boolean)).toHaveLength(8);
    expect(channelWindow(32, 0, 8)).toMatchObject({ first: 0, last: 7 });
  });
});

// ── The inbox: download, review, apply ──────────────────────────────────────

const songs: Record<string, MergeSong> = {};
const server = { replies: {} as Record<string, { id: string; size: number; createdAt: number }[]>, deleted: [] as string[] };
const packed = (name: string) => packShare({ name, bytes: new Uint8Array([1]), companions: [] });

vi.mock('../shareApi', () => ({
  listReplies: async (shareId: string) => server.replies[shareId] ?? [],
  downloadShare: async (shareId: string) => packed(`${shareId}.mod`),
  downloadReply: async (_s: string, replyId: string) => packed(`${replyId}.mod`),
  dismissReply: async (_s: string, id: string) => { server.deleted.push(id); },
}));
vi.mock('../shareService', () => ({
  ownerKeys: () => ({ here: 'key', other: 'key' }),
  currentSong: async () => ({ song: { name: 'open.mod', bytes: new Uint8Array([1]), companions: [] }, warnings: [] }),
  openSharedSong: async () => {},
}));
vi.mock('@/lib/song/openSong', () => ({
  openDeckTrack: async ({ name }: { name: string }) => {
    const s = songs[name.replace('.mod', '')];
    return { song: { patterns: s.patterns, songPositions: s.order, instruments: s.instruments } };
  },
}));
/** What the undo step wrote, played onto a copy of the open song. */
let written: { patterns: MergeSong['patterns']; patternOrder: number[] } | null = null;
const multiPatternEdit = vi.fn((_label: string, edit: (s: NonNullable<typeof written>) => void) => {
  written = { patterns: structuredClone(songs.open.patterns), patternOrder: [...songs.open.order] };
  edit(written);
});
vi.mock('@stores/useTrackerStore', () => ({ useTrackerStore: { getState: () => ({ multiPatternEdit }) } }));
vi.mock('@stores/useInstrumentStore', () => ({ useInstrumentStore: { getState: () => ({ instruments: [] }) } }));

describe('Apply All', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    written = null;
    multiPatternEdit.mockClear();
    server.deleted = [];
    Object.assign(songs, { here: song([1, 2, 3, 4]), open: song([1, 2, 3, 4]), other: song([60, 61, 62, 63]) });
  });

  it('applies every waiting reply for the open song in one undo step, oldest first, and deletes none', async () => {
    Object.assign(songs, { r1: song([7, 2, 3, 4]), r2: song([1, 5, 3, 4]), r3: song([8, 2, 3, 9]) });
    // Listed newest first: the order must come from the time, not from the list.
    server.replies = { here: [{ id: 'r3', size: 1, createdAt: 30 }, { id: 'r1', size: 1, createdAt: 10 }, { id: 'r2', size: 1, createdAt: 20 }] };
    const inbox = await import('../shareInbox');
    await inbox.refreshShareInbox();
    await inbox.reviewNextReply();
    expect(inbox.useShareInboxStore.getState().review?.replies.map((r) => [r.reply.replyId, r.left])).toEqual([['r1', null], ['r2', null], ['r3', null]]);
    await inbox.applyReview();
    expect(multiPatternEdit).toHaveBeenCalledTimes(1);
    expect(notes(written!)).toEqual([8, 5, 3, 9]);
    expect(inbox.useShareInboxStore.getState().waiting.map((r) => r.handled)).toEqual([true, true, true]);
    expect(server.deleted).toEqual([]);
  });

  it('leaves a reply to another song out of the open song, says so, and keeps it waiting', async () => {
    Object.assign(songs, { away: song([60, 61, 62, 99]), r1: song([1, 2, 3, 9]) });
    server.replies = { other: [{ id: 'away', size: 1, createdAt: 5 }], here: [{ id: 'r1', size: 1, createdAt: 10 }] };
    const inbox = await import('../shareInbox');
    await inbox.refreshShareInbox();
    await inbox.reviewNextReply();
    expect(inbox.useShareInboxStore.getState().review?.replies.map((r) => [r.reply.replyId, r.left])).toEqual([['away', 'other-song'], ['r1', null]]);
    await inbox.applyReview();
    expect(multiPatternEdit).toHaveBeenCalledTimes(1);
    expect(notes(written!)).toEqual([1, 2, 3, 9]);
    expect(inbox.useShareInboxStore.getState().waiting.map((r) => [r.replyId, r.handled])).toEqual([['r1', true], ['away', false]]); // listed share by share
  });

  it('writes nothing when another song was opened while the review was up', async () => {
    songs.r1 = song([1, 2, 3, 9]);
    server.replies = { here: [{ id: 'r1', size: 1, createdAt: 10 }] };
    const inbox = await import('../shareInbox');
    await inbox.refreshShareInbox();
    await inbox.reviewNextReply();
    songs.open = song([60, 61, 62, 63]);
    await inbox.applyReview();
    expect(multiPatternEdit).not.toHaveBeenCalled();
    expect(inbox.useShareInboxStore.getState().waiting[0].handled).toBe(false);
  });
});
