/**
 * A grid edit of an opened .v2m was refused with a notice, because no edit reached its player. The next play now loads the
 * file with the edit; an unedited song still plays the bytes that were opened.
 */
import { describe, expect, it, vi } from 'vitest';
import { importV2M } from '@/lib/import/V2MToPattern';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

describe('an edited .v2m', () => {
  it('is what the next play loads', async () => {
    const bytes = readFileSync('public/data/songs/v2/gamma projection.v2m');
    const { loadV2MFile } = await import('@/lib/song/songBranches');
    expect((await loadV2MFile(new File([new Uint8Array(bytes)], 'gamma projection.v2m'))).success).toBe(true);
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    (globalThis as { __liveSong?: () => unknown }).__liveSong = () => liveTrackerSong();
    const { playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { editedModuleForPlay } = await import('@/engine/replayer/editedModuleForPlay');
    const { useTrackerStore } = await import('@/stores/useTrackerStore');
    const { notify } = await import('@/stores/useNotificationStore');
    const played = async () => {
      const song = liveTrackerSong();
      const descriptor = playingDescriptor(song)!;
      expect(descriptor.key).toBe('V2M');
      return editedModuleForPlay(song, descriptor);
    };
    expect(await played()).toBeNull();

    const patterns = useTrackerStore.getState().patterns;
    const pattern = patterns.findIndex((p) => p.channels[0].rows.some((c) => c.note > 0 && c.note < 96));
    const row = patterns[pattern].channels[0].rows.findIndex((c) => c.note > 0 && c.note < 96);
    const note = patterns[pattern].channels[0].rows[row].note + 1;
    useTrackerStore.getState().setCell(0, row, { note }, pattern);
    expect(notify.warning).not.toHaveBeenCalled();
    const data = await played();
    expect(data).not.toBeNull();
    const heard = importV2M(new Uint8Array(data as Uint8Array).slice().buffer).patterns;
    expect(heard[pattern].channels[0].rows[row].note).toBe(note);

    // What a .v2m has no place for is still refused
    useTrackerStore.getState().setCell(0, row, { effTyp: 1, eff: 2 }, pattern);
    expect(notify.warning).toHaveBeenCalledTimes(1);
  });
});
