/**
 * 2026-12-16 (owner: "the master fx on/off switch dont work"): the quick
 * switch emptied the global master chain, but master effects aimed at
 * channels live in the isolation slots, and the slot builder read
 * `masterEffects` without the bypass flag, so they kept playing. A project
 * with per-channel master effects (here a GT Ultra song) heard no change.
 */
import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ routed: [] as Map<number, unknown[]>[] }));

vi.mock('../ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ChannelRoutedEffects')>()),
  refreshChannelIsolation: async () => ({ engine: {}, reason: null }),
  getChannelRoutedEffectsManager: () => ({
    setStripRouter: () => {},
    rebuild: async (_inserts: unknown, _engine: unknown, routed: Map<number, unknown[]>) => { state.routed.push(routed); },
  }),
}));
vi.mock('../../ToneEngine', () => ({ getToneEngine: () => ({ masterEffectsInput: {}, setChannelStripDestination: () => {} }) }));

import { rebuildWasmEffectsNow } from '@stores/useMixerStore';
import { useAudioStore } from '@stores/useAudioStore';

describe('master FX quick switch and channel slots', () => {
  it('bypass empties the routed master effects, switching back restores them', async () => {
    useAudioStore.setState({
      masterEffects: [{ id: 'comp', category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: {}, selectedChannels: [0] }],
      masterEffectsBypassed: false,
    } as never);
    await rebuildWasmEffectsNow();
    expect(state.routed.at(-1)?.get(0)?.length).toBe(1);

    useAudioStore.setState({ masterEffectsBypassed: true } as never);
    await rebuildWasmEffectsNow();
    expect(state.routed.at(-1)?.size).toBe(0);

    useAudioStore.setState({ masterEffectsBypassed: false } as never);
    await rebuildWasmEffectsNow();
    expect(state.routed.at(-1)?.get(0)?.length).toBe(1);
  });
});
