/**
 * A peer's edit that arrived while its song was still being decoded went into the outgoing song and was gone when the
 * shared song landed. The peer's changes wait, in order, until the song they belong to is in place.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollaborationClient } from '../CollaborationClient';
import type { DataChannelMsg, SavedProject } from '../types';

/** Every decode waits here until the test ends it. */
const decodes: Array<{ finish: () => void; fail: () => void }> = [];
/** Holds the end of applySong, after the patterns have landed. */
let holdApplyEnd: Promise<void> | null = null;
let endApply = (): void => {};

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/song/restoreFromStoredBytes', async (orig) => {
  const actual = await orig<typeof import('@/lib/song/restoreFromStoredBytes')>();
  return {
    ...actual,
    restoreFromStoredBytes: async (...a: Parameters<typeof actual.restoreFromStoredBytes>) => {
      await new Promise<void>((resolve, reject) => decodes.push({ finish: resolve, fail: () => reject(new Error('broken module')) }));
      return actual.restoreFromStoredBytes(...a);
    },
  };
});
vi.mock('@/lib/song/applySong', async (orig) => {
  const actual = await orig<typeof import('@/lib/song/applySong')>();
  return { ...actual, applySong: async (...a: Parameters<typeof actual.applySong>) => { await actual.applySong(...a); await holdApplyEnd; } };
});

import '@/stores/useCursorStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { useProjectStore } from '@/stores/useProjectStore';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { notify } from '@/stores/useNotificationStore';
import { applyRemotePatch, startSongSync, stopSongSync } from '../SongSyncLayer';

const emptyCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
const cell = (note: number) => ({ ...emptyCell, note, instrument: 1 });

async function project(name: string): Promise<SavedProject> {
  const { makeEmptyTestSnapshot } = await import('@hooks/useProjectPersistence');
  const p = structuredClone(makeEmptyTestSnapshot()) as unknown as Record<string, unknown>;
  p.metadata = { ...(p.metadata as object), name };
  p.patterns = [{
    id: 'p0', name: 'P0', length: 16,
    channels: [{ id: 'c0', name: 'Channel 1', rows: Array.from({ length: 16 }, () => ({ ...emptyCell })), muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null }],
  }];
  p.patternOrder = [0];
  delete p.nativeEngineData;
  delete p.nativeEngineMeta;
  return p as unknown as SavedProject;
}

const fullSync = async (name: string): Promise<DataChannelMsg> => ({ type: 'full_sync', project: await project(name) });
const edit = (ri: number, note: number): DataChannelMsg => ({ type: 'cell', pi: 0, ci: 0, ri, cell: cell(note) });
const note = (ri: number) => useTrackerStore.getState().patterns[0].channels[0].rows[ri]?.note;
const songName = () => useProjectStore.getState().metadata.name;
const decoding = (n: number) => vi.waitFor(() => expect(decodes).toHaveLength(n), { timeout: 20_000 });
const loadEnded = () => vi.waitFor(() => expect(useSongLoadStore.getState().depth).toBe(0), { timeout: 20_000 });
const landed = async (name: string) => { await vi.waitFor(() => expect(songName()).toBe(name), { timeout: 20_000 }); await loadEnded(); await new Promise((r) => setTimeout(r, 20)); };

function peer(): { client: CollaborationClient; sent: DataChannelMsg[] } {
  const sent: DataChannelMsg[] = [];
  return { client: { send: (m: DataChannelMsg) => { sent.push(m); } } as unknown as CollaborationClient, sent };
}

describe('changes made while a shared song is being opened', { timeout: 60_000 }, () => {
  beforeEach(async () => {
    decodes.length = 0;
    holdApplyEnd = null;
    vi.mocked(notify.error).mockClear();
    applyRemotePatch(await fullSync('outgoing'));
    await decoding(1);
    decodes[0].finish();
    await landed('outgoing');
    decodes.length = 0;
  });
  // A failed case must not leave its open running into the next one.
  afterEach(async () => {
    stopSongSync();
    endApply();
    for (const d of decodes) d.finish();
    await loadEnded();
  });

  it('edits of the peer are in the shared song, the last one on a cell wins, and none is sent back', async () => {
    const { client, sent } = peer();
    startSongSync(client);
    applyRemotePatch(await fullSync('shared'));
    await decoding(1);
    applyRemotePatch(edit(3, 40));
    applyRemotePatch(edit(3, 41));
    applyRemotePatch({ type: 'patch_batch', ops: [{ pi: 0, ci: 0, ri: 5, cell: cell(50) }] });
    expect(note(3), 'the outgoing song is left alone').toBe(0);
    decodes[0].finish();
    await landed('shared');
    expect([note(3), note(5)]).toEqual([41, 50]);
    expect(sent).toEqual([]);
    applyRemotePatch(edit(6, 60));
    expect(note(6), 'later edits go in at once').toBe(60);
  });

  it('of two songs in a row the last one wins, whichever decodes first, with its own edits only', async () => {
    applyRemotePatch(await fullSync('first'));
    await decoding(1);
    applyRemotePatch(edit(1, 10));
    applyRemotePatch(await fullSync('second'));
    applyRemotePatch(edit(2, 20));
    // Two decodes at once: the second one ends first.
    await new Promise((r) => setTimeout(r, 200));
    decodes[1]?.finish();
    await new Promise((r) => setTimeout(r, 200));
    decodes[0].finish();
    await decoding(2);
    decodes[1].finish();
    await landed('second');
    expect([note(1), note(2)]).toEqual([0, 20]);
  });

  it('a song that fails to decode: its edits stay out of the open song and the user is told', async () => {
    applyRemotePatch(await fullSync('broken'));
    await decoding(1);
    applyRemotePatch(edit(3, 40));
    decodes[0].fail();
    await loadEnded();
    await vi.waitFor(() => expect(notify.error).toHaveBeenCalledTimes(1));
    expect(vi.mocked(notify.error).mock.calls[0][0]).toContain('not applied: 1.');
    expect(note(3)).toBe(0);
  });

  it('a song that waited behind a failed one still opens with its edits', async () => {
    applyRemotePatch(await fullSync('broken'));
    await decoding(1);
    applyRemotePatch(await fullSync('good'));
    applyRemotePatch(edit(4, 44));
    decodes[0].fail();
    await decoding(2);
    decodes[1].finish();
    await landed('good');
    expect(note(4)).toBe(44);
  });

  it('a local edit during the decode is not sent; one made after the song landed is', async () => {
    const { client, sent } = peer();
    startSongSync(client);
    holdApplyEnd = new Promise<void>((r) => { endApply = r; });
    applyRemotePatch(await fullSync('shared'));
    await decoding(1);
    useTrackerStore.getState().setCell(0, 1, cell(30));
    decodes[0].finish();
    await vi.waitFor(() => expect(songName()).toBe('shared'), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 20)); // the load names the channels in a timer
    expect(sent).toEqual([]);
    useTrackerStore.getState().setCell(0, 2, cell(31));
    endApply();
    await loadEnded();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ type: 'cell', pi: 0, ci: 0, ri: 2, cell: { note: 31 } });
    expect([note(1), note(2)]).toEqual([0, 31]);
  });

  it('leaving during the decode: the song lands with what the peer sent, and nothing goes to the next peer', async () => {
    startSongSync(peer().client);
    applyRemotePatch(await fullSync('shared'));
    await decoding(1);
    applyRemotePatch(edit(3, 40));
    stopSongSync();
    const next = peer();
    startSongSync(next.client);
    decodes[0].finish();
    await landed('shared');
    expect(note(3)).toBe(40);
    expect(next.sent).toEqual([]);
  });

  it('after a song that fails to open no edit goes either way, with one notice and one request, until a song opens', async () => {
    const { client, sent } = peer();
    startSongSync(client);
    applyRemotePatch(await fullSync('broken'));
    await decoding(1);
    decodes[0].fail();
    await vi.waitFor(() => expect(notify.error).toHaveBeenCalledTimes(1), { timeout: 20_000 });
    expect(sent).toEqual([{ type: 'sync_request' }]);

    const bpm = useTransportStore.getState().bpm;
    applyRemotePatch(edit(3, 40));
    applyRemotePatch({ type: 'bpm', value: bpm + 7 });
    expect([note(3), useTransportStore.getState().bpm], 'the peer edits another song').toEqual([0, bpm]);
    useTrackerStore.getState().setCell(0, 4, cell(41));
    useTransportStore.getState().setBPM(bpm + 9);
    expect(sent, 'and so does this side').toHaveLength(1);

    applyRemotePatch(await fullSync('broken again'));
    await decoding(2);
    decodes[1].fail();
    await loadEnded();
    await new Promise((r) => setTimeout(r, 20));
    applyRemotePatch(edit(3, 40));
    expect(note(3)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(notify.error).toHaveBeenCalledTimes(1);

    applyRemotePatch(await fullSync('good'));
    await decoding(3);
    decodes[2].finish();
    await landed('good');
    applyRemotePatch(edit(3, 40));
    expect(note(3)).toBe(40);
    useTrackerStore.getState().setCell(0, 5, cell(42));
    expect(sent.slice(1)).toMatchObject([{ type: 'cell', ri: 5, cell: { note: 42 } }]);
  });

  it('a peer that asks for the song again gets it', () => {
    const { client, sent } = peer();
    startSongSync(client);
    applyRemotePatch({ type: 'sync_request' });
    expect(sent).toMatchObject([{ type: 'full_sync', project: { metadata: { name: 'outgoing' } } }]);
  });
});
