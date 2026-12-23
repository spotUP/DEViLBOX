/**
 * Auto FX toggled on and off quickly left the wrong chain playing (2026-12-10:
 * "swappin auto master fx on off back and forth leaves it off").
 *
 * A full rebuild (new chain, slow effect creation) was still in flight when the
 * next call came in for the chain that was still live. That call took the
 * parameter fast path - it compared against the chain about to be replaced -
 * and returned without superseding the rebuild, so the stale chain landed last.
 * The last call must win.
 */
import { describe, it, expect, vi } from 'vitest';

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
      await new Promise((r) => setTimeout(r, 30)); // worklet module load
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
vi.mock('../../../stores/useAudioStore', () => ({ useAudioStore: { getState: () => ({ presetGainCompensationDb: 0 }) } }));

import { rebuildMasterEffects, type MasterEffectsContext } from '../MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (id: string): EffectConfig => ({ id, type: 'Reverb', category: 'tonejs', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig);
const node = () => ({ connect() {}, disconnect() {}, dispose() {} });

describe('master FX fast path supersedes a rebuild in flight', () => {
  it('keeps the chain of the last call', async () => {
    const user = fx('user-reverb');
    const ctx = {
      masterEffectsInput: node(),
      blepInput: node(),
      masterEffectsNodes: [],
      masterEffectConfigs: new Map([[user.id, { node: node(), config: user }]]),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    // Auto on (new chain, slow), then straight back off (the user chain).
    const on = rebuildMasterEffects(ctx, [fx('auto-fx-eq'), fx('auto-fx-comp')]);
    const off = rebuildMasterEffects(ctx, [user]);
    await Promise.all([on, off]);

    expect([...ctx.masterEffectConfigs.keys()]).toEqual([user.id]);
  });
});
