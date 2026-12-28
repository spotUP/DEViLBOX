/**
 * The two Play buttons of the toolbar, pressed while the last session is still being restored. The press belongs to
 * the restored song: it is held until that song is there (row PLAY-BEFORE-RESTORE-LOST). The keys and the store calls
 * are in lib/startup/__tests__/playPressedDuringBootRestore.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const scratch = vi.hoisted(() => ({ brake: vi.fn(), engineInit: vi.fn(async () => {}) }));
vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), start: async () => {} }));
const any = vi.hoisted(() => (own: Record<string, unknown>) => new Proxy(own, { get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : () => undefined) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => any({ init: scratch.engineInit }), ToneEngine: class {} }));
vi.mock('@engine/TrackerReplayer', () => ({ getTrackerReplayer: () => any({ isPlaying: () => false, isSuppressNotes: false }), TrackerReplayer: class {} }));
vi.mock('@engine/TrackerScratchController', () => ({ getTrackerScratchController: () => any({ triggerElectronicBrake: scratch.brake }) }));

import { FT2Toolbar } from '../FT2Toolbar/FT2Toolbar';
import { unloadSong } from '@/lib/song/songLifecycle';
import { beginBootRestore, endBootRestore, resetBootRestoreForTest } from '@/lib/startup/bootRestore';
import { useTransportStore } from '@stores/useTransportStore';

const transport = () => useTransportStore.getState();
/** The handler waits 60 ms for the engine's mute and unmute before it plays. */
const flush = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 150)); });
const press = (which: 'play-song' | 'play-pattern'): void => { fireEvent.click(document.querySelector(`[data-transport="${which}"]`)!); };

/** What the restore does to the transport: the placeholder song is unloaded, the saved one lands. */
async function finishRestore(): Promise<void> {
  await act(async () => { await unloadSong(); });
  await flush();
  expect(transport().isPlaying, 'nothing plays before the restored song is there').toBe(false);
  act(() => endBootRestore());
  await flush();
}

describe('the toolbar Play buttons during the session restore', () => {
  beforeEach(() => {
    resetBootRestoreForTest();
    transport().stop();
    transport().setIsLooping(false);
    scratch.brake.mockReset().mockImplementation(() => transport().stop());
    scratch.engineInit.mockClear();
    beginBootRestore();
    render(<FT2Toolbar />);
  });
  afterEach(() => { cleanup(); resetBootRestoreForTest(); transport().stop(); });

  it.each([['play-song', false], ['play-pattern', true]] as const)('%s starts the restored song by itself', async (button, loops) => {
    press(button);
    await flush();
    expect(transport().isPlaying, 'the placeholder never plays').toBe(false);
    expect(scratch.engineInit, 'the button does nothing to the placeholder song').not.toHaveBeenCalled();
    await finishRestore();
    expect(transport().isPlaying).toBe(true);
    expect(transport().isLooping).toBe(loops);
  });

  it('a second press on Play Song takes it back', async () => {
    press('play-song');
    press('play-song');
    await finishRestore();
    expect(transport().isPlaying).toBe(false);
  });

  it('a second press on Play Pattern keeps it', async () => {
    press('play-pattern');
    press('play-pattern');
    await finishRestore();
    expect(transport()).toMatchObject({ isPlaying: true, isLooping: true });
  });

  it('nothing pressed: nothing plays; pressed after the restore: it plays at once', async () => {
    await finishRestore();
    expect(transport().isPlaying).toBe(false);
    press('play-song');
    await flush();
    expect(transport().isPlaying).toBe(true);
  });
});
