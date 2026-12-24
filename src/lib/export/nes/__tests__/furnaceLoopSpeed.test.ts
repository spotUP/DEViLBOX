// @vitest-environment happy-dom
/**
 * Rise_against_the_ashes_to_the_new_dawn sets speed 1 on its last rows. Furnace starts such a song over at its own
 * speed (loopModality 0: DivEngine::reset reloads it); our sequencer raced on at speed 1, so app and ROM differed.
 * Plays a four-row song through the real engine, worklet and WASM; silent.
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

/** Four rows, notes on rows 0 and 2 of pulse 1, speed 1 on the last row. */
const fourRows = (loopModality: number) => (song: TrackerSong): void => {
  const native = song.furnaceNative!;
  // The sequencer gets the parser's packed copy, not the named flag: loopModality is bits 4 and 5.
  const packed = native.compatFlags?._flagsExt as number;
  native.compatFlags = { ...native.compatFlags, loopModality, _flagsExt: (packed & ~0x30) | (loopModality << 4) };
  const sub = native.subsongs[native.activeSubsong];
  sub.patLen = 4;
  sub.ordersLen = 1;
  sub.channels.forEach((channel, ch) => {
    sub.orders[ch] = [0];
    const rows = Array.from({ length: 4 }, (_, r) => ({
      note: ch === 0 && r === 0 ? 48 : ch === 0 && r === 2 ? 55 : -1,
      ins: -1,
      vol: -1,
      effects: ch === 0 && r === 3 ? [{ cmd: 0x09, val: 1 }, { cmd: 0x0f, val: 1 }] : [],
    }));
    channel.effectCols = 2;
    channel.patterns = new Map([[0, { rows }]]);
  });
};

/** How often pulse 1's low period byte changes in four seconds: twice per pass of the song. */
async function noteChanges(loopModality: number): Promise<number> {
  const { batches } = await captureBatches('furnace/nes/Rise_against_the_ashes_to_the_new_dawn.fur', 4, fourRows(loopModality));
  const pairs = batches.flatMap((b) => Array.from(b.pairs));
  let last = -1, changes = 0;
  for (let i = 0; i < pairs.length; i += 2) {
    if (pairs[i] !== 0x4002 || pairs[i + 1] === last) continue;
    last = pairs[i + 1];
    changes++;
  }
  return changes;
}

it('starts the song over at its own speed after a speed effect on the last row', async () => {
  const changes = await noteChanges(0); // 19 to 24 ticks a pass, 240 ticks
  expect(changes).toBeGreaterThanOrEqual(18);
  expect(changes).toBeLessThanOrEqual(28);
}, 120000);

it('keeps the last speed when the song says the loop resets nothing', async () => {
  expect(await noteChanges(2)).toBeGreaterThan(60);
}, 120000);
