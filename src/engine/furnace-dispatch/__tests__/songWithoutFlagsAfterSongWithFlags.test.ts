// @vitest-environment happy-dom
/**
 * A song without compatibility flags played with the flags of the song before it: the chips are kept from
 * song to song and the engine sent the flags only when the song had some.
 * Plays the real file through the real engine, worklet and WASM; silent.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { captureBatches, setupDispatchCapture } from '@/lib/export/__tests__/dispatchCaptureHarness';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@utils/audio-context', () => ({
  getDevilboxAudioContext: () => { throw new Error('no audio context under test'); },
  getNativeAudioNode: () => null,
}));

beforeAll(setupDispatchCapture, 120000);

const withFlags = (compatFlags: object | undefined) => (song: TrackerSong): void => {
  Object.assign(song.furnaceNative!, { compatFlags });
};

/** Every register write of the first four seconds, in order. */
async function writes(compatFlags: object | undefined): Promise<number[]> {
  const { batches } = await captureBatches('furnace/nes/Famitune1.fur', 4, withFlags(compatFlags));
  return batches.flatMap((b) => Array.from(b.pairs));
}

it('plays a song without flags the same after a song with flags as on its own', async () => {
  const alone = await writes(undefined);
  expect(alone.length).toBeGreaterThan(100);
  const oldPitch = await writes({ linearPitch: 0 });
  expect(oldPitch).not.toEqual(alone); // the flag is audible in this song
  expect(await writes(undefined)).toEqual(alone);
}, 120000);
