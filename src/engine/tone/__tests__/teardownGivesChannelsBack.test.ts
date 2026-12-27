/**
 * Owner, 2026-12-27: the raw export of anthrox_intro.dm2 was a silent file, with the "No sound" notice while it ran.
 *
 * Every channel of the song sat in an effect slot. A raw export releases the slots with no engine at hand, and the
 * worklet was never told: all four channels stayed out of the engine's own mix.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ hasReplacedInstruments: false }) }));

import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';

const engineMock = () => ({ removeIsolation: vi.fn(), addIsolation: vi.fn(), updateIsolationMask: vi.fn() });
const slot = (slotIndex: number, channels: number[]) => ({
  slotIndex, channels, effectNodes: [], effectConfigs: [], stripJunction: null,
  outputGain: { disconnect() {} }, worklet: { disconnect() {} },
});
function managerOn(engine: ReturnType<typeof engineMock>) {
  const mgr = Object.create(ChannelRoutedEffectsManager.prototype) as ChannelRoutedEffectsManager;
  Object.assign(mgr, {
    slots: [slot(0, [0]), slot(1, [1, 3]), slot(2, [2])], slotsEngine: engine,
    sidechainTaps: new Map(), shapeInserts: new Map(),
  });
  return mgr;
}

describe('emptying the effect slots', () => {
  it('gives the channels back to the engine when the caller has no engine', () => {
    const engine = engineMock();
    managerOn(engine).teardown();
    expect(engine.removeIsolation.mock.calls).toEqual([[0], [1], [2]]);
  });

  it('tells the engine that holds the slots, not the engine of the next song', () => {
    const [old, next] = [engineMock(), engineMock()];
    managerOn(old).teardown(next);
    expect(old.removeIsolation).toHaveBeenCalledTimes(3);
    expect(next.removeIsolation).not.toHaveBeenCalled();
  });
});
