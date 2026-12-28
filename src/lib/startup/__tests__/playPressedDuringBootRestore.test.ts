/**
 * Play pressed while the previous session is still being restored was lost: the restore unloads the
 * placeholder song, and that stop took the press with it. The press is held and acts on the restored song.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const scratch = vi.hoisted(() => ({ brake: vi.fn() }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    init: async () => {}, stop: () => {}, releaseAll: () => {}, connectMeters: () => {}, disconnectMeters: () => {},
  }),
}));
vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, isSuppressNotes: false, stop: () => {}, releaseSong: () => {} }),
}));
vi.mock('@engine/TrackerScratchController', () => ({
  getTrackerScratchController: () => ({ triggerElectronicBrake: scratch.brake }),
}));
vi.mock('@/engine/replayer/NativeEngineRouting', () => ({ releaseEngineSubscriptions: () => {} }));
vi.mock('@/engine/ChannelFilterManager', () => ({ getChannelFilterManager: () => ({ resetAll: () => {} }) }));
vi.mock('@/engine/dub/DubLanePlayer', () => ({ dubLanePlayer: { setLane: () => {} } }));
vi.mock('@/lib/uprough/auditionPlayer', () => ({ stopAudition: () => {} }));

import { playPattern, playSong, playStopToggle, stopPlayback } from '@engine/keyboard/commands/transport';
import { unloadSong } from '@/lib/song/songLifecycle';
import { useTransportStore } from '@stores/useTransportStore';
import { registerInstrumentStore } from '@stores/storeAccess';
import { beginBootRestore, endBootRestore, resetBootRestoreForTest } from '../bootRestore';

registerInstrumentStore({ getState: () => ({ autoBakeInstruments: () => {} }) });

const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const transport = () => useTransportStore.getState();

/** What the restore does to the transport: the placeholder song is unloaded, the saved one lands. */
const finishRestore = async (): Promise<void> => {
  await unloadSong();
  await flush();
  expect(transport().isPlaying).toBe(false);
  endBootRestore();
  await flush();
};

describe('Play pressed while the session is being restored', () => {
  beforeEach(() => {
    resetBootRestoreForTest();
    transport().stop();
    // The real brake ends in the store's stop when nothing plays.
    scratch.brake.mockReset().mockImplementation(() => transport().stop());
    beginBootRestore();
  });

  it.each([
    ['the space key', () => { playStopToggle(); }],
    ['the Play Song key', () => { playSong(); }],
    ['the Play Pattern key', () => { playPattern(); }],
    ['the transport toggle', () => { void transport().togglePlayPause(); }],
    ['a plain play call', () => { void transport().play(); }],
  ])('starts the restored song by itself: %s', async (_name, press) => {
    press();
    await flush();
    expect(transport().isPlaying).toBe(false); // the placeholder never plays
    await finishRestore();
    expect(transport().isPlaying).toBe(true);
  });

  it('a second press takes it back, a third counts again', async () => {
    playStopToggle();
    playStopToggle();
    playStopToggle();
    playStopToggle();
    await finishRestore();
    expect(transport().isPlaying).toBe(false);

    beginBootRestore();
    playStopToggle(); playStopToggle(); playStopToggle();
    await finishRestore();
    expect(transport().isPlaying).toBe(true);
  });

  it('Stop takes it back', async () => {
    playStopToggle();
    stopPlayback();
    await finishRestore();
    expect(transport().isPlaying).toBe(false);
  });

  it('nothing pressed: the restore stays silent', async () => {
    await finishRestore();
    expect(transport().isPlaying).toBe(false);
  });
});
