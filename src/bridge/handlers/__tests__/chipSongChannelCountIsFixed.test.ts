/**
 * The FT2 panel's Channels input added a fifth channel to a GBS song (owner
 * 2026-12-07). A Game Boy has four voices: the channels of a chip rip or a
 * compiled replayer are its hardware voices and none can be added. GME songs
 * also fell to the MOD 'safe default' of 8 channels, behind a confirm dialog.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({ stop: () => undefined, hasReplacedInstruments: false, replacedInstrumentIds: [] }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = new Proxy({}, { get: () => () => Promise.resolve() });
  return { useInstrumentTypeStore: { getState: () => state } };
});

import { setChannelCount } from '../writeHandlers';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { resetStore } from '@/stores/__tests__/_harness';
import { channelCountIsFixed, suppressFormatChecks, restoreFormatChecks } from '@/lib/formatCompatibility';

const channels = () => useTrackerStore.getState().patterns[0].channels.length;
const noSong = { editorMode: 'classic', uadeEditableFileData: null, gmeFileData: null, c64SidFileData: null, eaglePlayerFileData: null, libopenmptFileData: null, songFormat: null };

describe('channel count of a chip song is fixed', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useFormatStore.setState(noSong as never);
  });

  it('a Game Boy song gains no channel from the store action or the tool', () => {
    useFormatStore.setState({ gmeFileData: new ArrayBuffer(16), songFormat: 'GBS' } as never);
    const before = channels();
    expect(channelCountIsFixed()).toBe(true);
    useTrackerStore.getState().addChannel();
    expect(channels()).toBe(before);
    expect(setChannelCount({ count: before + 1 })).toHaveProperty('error');
    expect(setChannelCount({ count: before })).toMatchObject({ ok: true });
    expect(channels()).toBe(before);
  });

  it('SID and eagleplayer songs are fixed too', () => {
    useFormatStore.setState({ c64SidFileData: new Uint8Array(16) } as never);
    expect(channelCountIsFixed()).toBe(true);
    useFormatStore.setState({ ...noSong, eaglePlayerFileData: new ArrayBuffer(16) } as never);
    expect(channelCountIsFixed()).toBe(true);
  });

  it('a new song and a libopenmpt module still gain channels', () => {
    const before = channels();
    expect(channelCountIsFixed()).toBe(false);
    useTrackerStore.getState().addChannel();
    expect(channels()).toBe(before + 1);
    useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: 'XM' } as never);
    expect(channelCountIsFixed()).toBe(false);
    expect(setChannelCount({ count: before + 2 })).toEqual({ ok: true, channelCount: before + 2 });
  });

  it('a fixed song loses no channel, except under suppressFormatChecks (importers, jingle teardown)', () => {
    const before = channels();
    useTrackerStore.getState().addChannel();
    expect(channels()).toBe(before + 1);
    useFormatStore.setState({ gmeFileData: new ArrayBuffer(16), songFormat: 'GBS' } as never);
    useTrackerStore.getState().removeChannel(before);
    expect(channels()).toBe(before + 1);
    expect(setChannelCount({ count: before })).toHaveProperty('error');
    suppressFormatChecks();
    try { useTrackerStore.getState().removeChannel(before); } finally { restoreFormatChecks(); }
    expect(channels()).toBe(before);
  });

  it('a UADE-editable song (Paula voices) is fixed both ways', () => {
    useFormatStore.setState({ uadeEditableFileData: new ArrayBuffer(16) } as never);
    const before = channels();
    expect(channelCountIsFixed()).toBe(true);
    useTrackerStore.getState().addChannel();
    useTrackerStore.getState().removeChannel(before - 1);
    expect(channels()).toBe(before);
  });

  it('Furnace and klystrack songs stay free: channels follow the chosen chips', () => {
    for (const editorMode of ['furnace', 'klystrack']) {
      useFormatStore.setState({ ...noSong, editorMode, uadeEditableFileData: new ArrayBuffer(16) } as never);
      expect(channelCountIsFixed()).toBe(false);
    }
    useFormatStore.setState({ ...noSong, editorMode: 'furnace' } as never);
    const before = channels();
    useTrackerStore.getState().addChannel();
    expect(channels()).toBe(before + 1);
    useTrackerStore.getState().removeChannel(before);
    expect(channels()).toBe(before);
  });
});
