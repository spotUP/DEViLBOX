// @vitest-environment happy-dom
/**
 * A song that resets its channels at the loop (loopModality 0) and loops to a later order played every pass one tick too long:
 * the WASM sequencer waited for the next tick before the first row of the loop. Real file, engine, worklet and WASM; silent.
 */
import { beforeAll, expect, it, vi } from 'vitest';
import { captureBatches, setupDispatchCapture } from '@/lib/export/__tests__/dispatchCaptureHarness';
import { batchesToNesEvents } from '@/lib/export/nes/nesCapture';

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

it('repeats a looped order after exactly its own length', async () => {
  // Order 3 of 64 rows at speed 6 and 60 Hz, looping to itself: 384 ticks a pass, after the 4 rows of order 0 and orders 1 and 2.
  const { batches } = await captureBatches('furnace/nes/going_up_a_step_at_time.fur', 32, (song) => {
    const s = song.furnaceNative!.subsongs[0];
    s.orders = s.orders.map((o) => o.slice(0, 4));
    s.ordersLen = 4;
    s.channels[5].patterns.get(s.orders[5][3])!.rows[63].effects = [{ cmd: 0x0b, val: 3 }];
  });
  const events = batchesToNesEvents(batches), t0 = events[0].sample;
  const ticks = new Map<number, string[]>();
  for (const e of events) if (e.kind !== 'control' && e.chip === 'vrc6') {
    const t = Math.round((e.sample - t0) * 60 / 44100);
    ticks.set(t, [...(ticks.get(t) ?? []), `${e.addr}=${e.value}`]);
  }
  const start = 24 + 3 * 384, pass = (k: number) => Array.from({ length: 300 }, (_, i) => (ticks.get(start + k * 384 + 10 + i) ?? []).join(' '));
  expect(pass(0).filter(Boolean).length).toBeGreaterThan(20);
  expect(pass(1)).toEqual(pass(0));
}, 120000);
