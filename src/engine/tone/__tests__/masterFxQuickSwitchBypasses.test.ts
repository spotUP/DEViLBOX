/**
 * Master FX quick switch (owner, 2026-12-15: "a quick switch toggle to turn
 * master fx on/off next to the master fx button"). Bypassed builds the chain
 * empty; switching back builds the same effects, because the store's effects
 * and their `enabled` flags are never rewritten.
 */
import { describe, it, expect, vi } from 'vitest';

const audioState = { presetGainCompensationDb: 0, masterEffectsBypassed: false };
vi.mock('tone', () => {
  class Node { connect() {} disconnect() {} dispose() {} }
  return {
    Gain: Node,
    Signal: class {},
    ToneAudioNode: Node,
    getContext: () => ({ state: 'running', rawContext: { createAnalyser: () => ({ connect() {}, disconnect() {} }) } }),
    start: async () => {},
  };
});
vi.mock('../../InstrumentFactory', () => ({
  InstrumentFactory: {
    createEffect: async () => {
      await new Promise((r) => setTimeout(r, 1)); // worklet module load
      return { connect() {}, disconnect() {}, dispose() {} };
    },
  },
}));
vi.mock('../connectAudio', () => ({ connectAudio: () => {} }));
vi.mock('@utils/audio-context', () => ({ getNativeAudioNode: () => null }));
vi.mock('../masterFxGraph', () => ({ assembleMasterFxGraph: () => ({ owned: [], input: {}, output: {}, bassLocked: false }) }));
vi.mock('../ChannelRoutedEffects', () => ({
  refreshChannelIsolation: async () => ({ engine: null }),
  getChannelIsolationSnapshot: () => ({ engine: null }),
  getChannelRoutedEffectsManager: () => null,
}));
vi.mock('../sidechainKey', () => ({ SIDECHAIN_KEY_DRUMS: -2, resolveDrumKeyChannel: () => null, channelRoleTargets: async () => [], onSongChange: () => {} }));
vi.mock('../../audio/signalPresence', () => ({ tapWhileSounding: () => () => {}, tapWhileRead: () => ({ read: () => {}, untap: () => {} }) }));
vi.mock('../EffectParameterEngine', () => ({ setEffectWet: () => {} }));
vi.mock('../../../stores/useAudioStore', () => ({ useAudioStore: { getState: () => audioState } }));

import { rebuildMasterEffects, type MasterEffectsContext } from '../MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (id: string, enabled = true): EffectConfig => ({ id, type: 'Reverb', category: 'tonejs', enabled, wet: 100, parameters: {} } as unknown as EffectConfig);
const node = () => ({ connect() {}, disconnect() {}, dispose() {} });

describe('Master FX quick switch', () => {
  it('bypass empties the built chain, switching back restores the same effects', async () => {
    const ctx = {
      masterEffectsInput: node(),
      blepInput: node(),
      masterEffectsNodes: [],
      masterEffectConfigs: new Map(),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;
    const effects = [fx('eq'), fx('off', false), fx('comp')];

    await rebuildMasterEffects(ctx, effects);
    expect([...ctx.masterEffectConfigs.keys()]).toEqual(['eq', 'comp']);

    audioState.masterEffectsBypassed = true;
    await rebuildMasterEffects(ctx, effects);
    expect([...ctx.masterEffectConfigs.keys()]).toEqual([]);
    expect(effects.map((e) => e.enabled)).toEqual([true, false, true]);

    audioState.masterEffectsBypassed = false;
    await rebuildMasterEffects(ctx, effects);
    expect([...ctx.masterEffectConfigs.keys()]).toEqual(['eq', 'comp']);
  });
});
