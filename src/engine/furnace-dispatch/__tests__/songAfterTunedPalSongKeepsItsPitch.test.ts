// @vitest-environment happy-dom
/**
 * A Furnace song without chip flags and with A-4 = 440 Hz played off key after a PAL song
 * tuned to 436 Hz: both use the 2A03 and the VRC6, the chips are kept from song to song, and
 * the engine sent the clock and tuning only when they were not the defaults.
 * Plays the real files through the real engine, worklet and WASM; silent.
 */
import { beforeAll, expect, it, vi } from 'vitest';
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

/** Every VRC6 period write, in order. */
async function vrc6Periods(rel: string): Promise<string[]> {
  const { batches } = await captureBatches(rel, 4);
  return batches.flatMap((b) => {
    const p = Array.from(b.pairs);
    return p.flatMap((reg, i) => (i % 2 === 0 && [0x9001, 0x9002, 0xa001, 0xa002, 0xb001, 0xb002].includes(reg)
      ? [`${reg.toString(16)}=${p[i + 1]}`] : []));
  });
}

it('plays a plain song at the same pitch after a tuned PAL song as on its own', async () => {
  const alone = await vrc6Periods('furnace/nes/Famitune1.fur');
  expect(alone.length).toBeGreaterThan(50);
  const tunedPal = await vrc6Periods('furnace/nes/oby1_ingame.fur');
  expect(tunedPal.length).toBeGreaterThan(0);
  expect(await vrc6Periods('furnace/nes/Famitune1.fur')).toEqual(alone);
}, 120000);
