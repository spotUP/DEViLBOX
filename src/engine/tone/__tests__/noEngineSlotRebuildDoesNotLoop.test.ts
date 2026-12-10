/**
 * 2026-12-10: with no isolation engine, the slot builder rebuilt the master
 * chain but left the slots claiming routed master effects. The chain rebuild
 * saw those claims and asked for another slot rebuild, which landed in the
 * same branch: a loop that created a fresh copy of every master effect per
 * pass (250 Vocoder instances, then Wasm out of memory). The no-engine branch
 * must empty the slots so the loop ends after one pass.
 */
import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ holds: true, chainRebuilds: 0, teardowns: 0 }));

vi.mock('../ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ChannelRoutedEffects')>()),
  refreshChannelIsolation: async () => ({ engine: null, reason: 'none' }),
  getChannelRoutedEffectsManager: () => ({
    holdsRoutedMasterEffects: () => state.holds,
    teardown: () => { state.teardowns++; state.holds = false; },
  }),
}));
vi.mock('../../ToneEngine', () => ({
  getToneEngine: () => ({
    // The real chain (MasterEffectsChain clearSlots) schedules a slot rebuild
    // whenever the slots still hold routed master effects and none are aimed.
    rebuildMasterEffects: async () => {
      state.chainRebuilds++;
      if (state.holds) {
        const { scheduleWasmEffectRebuild } = await import('@stores/useMixerStore');
        scheduleWasmEffectRebuild();
      }
    },
  }),
}));

import { scheduleWasmEffectRebuild } from '@stores/useMixerStore';
import { useAudioStore } from '@stores/useAudioStore';

describe('slot rebuild with no isolation engine', () => {
  it('empties the slots and rebuilds the chain once, not in a loop', async () => {
    useAudioStore.setState({
      masterEffects: [{ id: 'voc', category: 'wasm', type: 'Vocoder', enabled: true, wet: 100, parameters: {}, selectedChannels: [0] }],
    } as never);
    scheduleWasmEffectRebuild();
    await new Promise((r) => setTimeout(r, 600));
    expect(state.teardowns).toBeGreaterThanOrEqual(1);
    expect(state.holds).toBe(false);
    expect(state.chainRebuilds).toBe(1);
  });
});
