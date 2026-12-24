// @vitest-environment happy-dom
/**
 * A song without samples or wavetables played with those of the song before it: the lists in the WASM only
 * grew, and an empty list was never sent.
 * Plays the real files through the real engine, worklet and WASM; silent.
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

const emptyLists = (song: TrackerSong): void => {
  Object.assign(song, { furnaceSamples: [], furnaceWavetables: [] });
};

/** Every register write of the first six seconds, in order. */
async function writes(file: string, edit?: (song: TrackerSong) => void): Promise<number[]> {
  const { batches } = await captureBatches(file, 6, edit);
  return batches.flatMap((b) => Array.from(b.pairs));
}

it.each([
  ['samples', 'furnace/nes/oby1_ingame.fur'],
  ['wavetables', 'furnace/pce/Peace.fur'],
])('plays a song without %s the same after a song with them as on its own', async (_kind, file) => {
  const alone = await writes(file, emptyLists);
  expect(alone.length).toBeGreaterThan(100);
  const full = await writes(file);
  expect(full).not.toEqual(alone); // the lists are audible in this song
  expect(await writes(file, emptyLists)).toEqual(alone);
  expect(await writes(file)).toEqual(full); // and the song that has them still plays whole
}, 120000);

it('fills both chips of a type with samples that arrive late, and with a shorter list before Play', async () => {
  const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  const { chipKeysFor } = await import('@engine/furnace-dispatch/chipKey');
  const file = 'furnace/misc/Inner Machinations YM2610B.fur';
  let samples: NonNullable<TrackerSong['furnaceSamples']> = [];
  let platform = 0;
  await captureBatches(file, 0.1, (song) => {
    samples = [...song.furnaceSamples!];
    platform = song.furnaceNative!.chipIds[0];
    emptyLists(song);
  });
  const engine = FurnaceDispatchEngine.getInstance();
  const keys = chipKeysFor([platform, platform]);
  await engine.createChip(keys[1], 44100);
  await engine.waitForChipCreated(keys[1]);
  /** Used bytes of each chip's sample memory. */
  const used = () => Promise.all(keys.map(async (key) => (await engine.getSampleRoms(key)).reduce((sum, b) => sum + b.bytes.length, 0)));
  expect(await used()).toEqual([0, 0]);

  engine.replaceModuleSamples(samples); // the list arrives after the song started without one
  const all = await used();
  expect(all[0]).toBeGreaterThan(0);
  expect(all[1]).toBe(all[0]);

  engine.setModuleSamples(samples.slice(0, 1)); // the next song; its synths fill the chips for the keyboard
  for (const key of keys) engine.uploadModuleSamplesToPlatform(key);
  const one = await used();
  expect(one[0]).toBeGreaterThan(0);
  expect(one[0]).toBeLessThan(all[0]);
  expect(one[1]).toBe(one[0]);

  engine.setModuleSamples(null); // a song without samples: one upload empties every chip
  engine.uploadModuleSamplesToPlatform(keys[0]);
  // Once rendered, an empty memory counts 256 bytes for each ADPCM part (ym2610shared.h, renderSamples).
  expect(await used()).toEqual([512, 512]);
}, 120000);
