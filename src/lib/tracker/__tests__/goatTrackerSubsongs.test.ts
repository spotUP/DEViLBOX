/**
 * GoatTracker subtunes go through the one subsong control (FT2 toolbar, subsongSwitch), not a GT toolbar copy.
 * The count is GoatTracker's own (gsong.c savesong: the last song with order lists on channels 0-2), the engine
 * holds the song played and edited, and a switch is live: playing stops, the orders of the new song are read,
 * and play restarts at its top.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { subsongStatus, switchSubsong } from '../subsongSwitch';
import { useFormatStore } from '@stores/useFormatStore';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { useTransportStore } from '@stores/useTransportStore';

type GTState = ReturnType<typeof useGTUltraStore.getState>;

describe('GoatTracker subsongs', () => {
  afterEach(() => {
    useFormatStore.setState({ goatTrackerSubsongs: null });
    useGTUltraStore.setState({ engine: null });
  });

  it('subsongStatus reports the GoatTracker songs in use; one song is no subsong', () => {
    const base = useFormatStore.getState();
    expect(subsongStatus({ ...base, goatTrackerSubsongs: { count: 3, current: 1 } }))
      .toEqual({ source: 'goattracker', count: 3, current: 1 });
    expect(subsongStatus({ ...base, goatTrackerSubsongs: null })).toBeNull();
  });

  it('switchSubsong sets the engine song, reads its orders and restarts play at its top', async () => {
    const engine = { song: 0, requestOrderData: vi.fn() };
    useGTUltraStore.setState({ engine: engine as unknown as GTState['engine'], sidCount: 1,
      playbackPos: { row: 5, position: 3, songPos: 3 } });
    useFormatStore.setState({ goatTrackerSubsongs: { count: 3, current: 0 } });
    const stop = vi.fn(); const play = vi.fn(async () => {});
    useTransportStore.setState({ isPlaying: true, stop, play });

    await switchSubsong(2);

    expect(engine.song).toBe(2);
    expect(useFormatStore.getState().goatTrackerSubsongs).toEqual({ count: 3, current: 2 });
    expect(engine.requestOrderData).toHaveBeenCalledTimes(3);
    expect(useGTUltraStore.getState().playbackPos.position).toBe(0);
    expect(stop).toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
  });
});
