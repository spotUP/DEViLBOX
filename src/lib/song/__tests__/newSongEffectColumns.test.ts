/**
 * Every new song shows two effect columns per channel (owner 2026-12-16).
 *
 * 09b1e69f01 set two in createEmptyPattern, but the wizard's path
 * (startNewSong -> useTabsStore.addTab) opened a hand-built pattern with no
 * channelMeta, so the editor fell back to one column. Drives startNewSong the
 * way the New Song wizard does, then reads each channel's effect column count.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => vi.fn(async () => {}) });
  return { getToneEngine: () => engine };
});
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => vi.fn(async () => {}) });
  return { getToneEngine: () => engine };
});
// Same stand-in as newSongEditRouting.test.ts: plain data fields, no-op methods.
const replayer = vi.hoisted(() => ({
  song: null as unknown,
  stop: () => undefined,
  loadSong: () => undefined,
  releaseSong: () => undefined,
  getSong: () => null,
  hasReplacedInstruments: false,
  replacedInstrumentIds: [] as number[],
}));
vi.mock('@/engine/TrackerReplayer', () => {
  const proxy = new Proxy(replayer, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  });
  return { getTrackerReplayer: () => proxy, peekTrackerReplayer: () => proxy };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import '@stores/useCursorStore';
import { startNewSong } from '@/lib/song/startNewSong';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useUIStore } from '@stores/useUIStore';
import { useNewSongWizard } from '@hooks/dialogs/useNewSongWizard';

const effectCols = (): (number | undefined)[] =>
  useTrackerStore.getState().patterns.flatMap((p) => p.channels.map((c) => c.channelMeta?.effectCols));

describe('a new song from the wizard', () => {
  it('gives every channel of an empty song two effect columns', async () => {
    await startNewSong({ kind: 'empty' });
    const cols = effectCols();
    expect(cols.length).toBeGreaterThan(0);
    expect(cols.every((n) => n === 2)).toBe(true);
  });

  it('gives a channel added to it two effect columns', async () => {
    await startNewSong({ kind: 'empty' });
    useTrackerStore.getState().addChannel();
    const pattern = useTrackerStore.getState().patterns[0]!;
    expect(pattern.channels.at(-1)?.channelMeta?.effectCols).toBe(2);
  });

  it('gives the hardware channels of a system preset two effect columns', async () => {
    await startNewSong({ kind: 'preset', presetId: 'ym2612', loadInstruments: false });
    const cols = effectCols();
    expect(cols.length).toBeGreaterThan(4); // the preset added channels beyond the blank four
    expect(cols.every((n) => n === 2)).toBe(true);
  });

  it('starts an empty song with one click on the Empty Song card', async () => {
    useTrackerStore.getState().setChannelMeta(0, { effectCols: 1 }); // the song before shows one column
    useUIStore.setState({ newSongWizardOpen: true });
    const { result } = renderHook(() => useNewSongWizard());
    act(() => result.current.chooseStartMode('empty'));
    expect(useUIStore.getState().newSongWizardOpen, 'one click closes the wizard').toBe(false);
    await vi.waitFor(() => expect(effectCols().every((n) => n === 2)).toBe(true));
  });

  it('moves to the format browser with one click on the Song Format card', () => {
    useUIStore.setState({ newSongWizardOpen: true });
    const { result } = renderHook(() => useNewSongWizard());
    act(() => result.current.chooseStartMode('browse'));
    expect(result.current.step).toBe(2);
    expect(result.current.startMode).toBe('browse');
  });
});
