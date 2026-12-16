/**
 * KLYS-NEWSONG-SILENT-PATTERN: a Klystrack New Song opened while another format's song played was never loaded
 * into KlysEngine (the load was skipped on any transport play), so edits went into the engine's previous song
 * and Play serialised that one: silent. Only the Klystrack engine playing is a reason to skip.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const loadSong = vi.fn(async () => ({}));
let klysRunning = false;

vi.mock('@/engine/klystrack/KlysEngine', () => ({
  KlysEngine: { getInstance: () => ({ ready: async () => {}, loadSong }) },
}));
vi.mock('@/engine/replayer/NativeEngineRouting', () => ({
  runningEngineInstance: async (key: string) => (key === 'Klystrack' && klysRunning ? {} : null),
}));

import { loadKlysSongData } from '../useKlysSongData';
import { useTransportStore } from '@stores/useTransportStore';

describe('loadKlysSongData', () => {
  beforeEach(() => { loadSong.mockClear(); });

  it('loads the song while another format plays', async () => {
    useTransportStore.setState({ isPlaying: true });
    klysRunning = false;
    await loadKlysSongData(new ArrayBuffer(8));
    expect(loadSong).toHaveBeenCalledTimes(1);
  });

  it('does not reload while the Klystrack engine plays', async () => {
    klysRunning = true;
    await loadKlysSongData(new ArrayBuffer(8));
    expect(loadSong).not.toHaveBeenCalled();
  });
});
