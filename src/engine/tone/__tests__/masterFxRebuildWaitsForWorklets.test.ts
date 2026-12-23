/**
 * Play start and preset switches played loud and dry for a moment before the
 * master effects kicked in (2026-12-17: "when i play a song it first plays at
 * high volume for a bit before the master fx kick in, master effects leak audio
 * when switched to").
 *
 * WASM effects pass audio through unprocessed until their worklet posts
 * 'ready'. The rebuild swapped the new chain in as soon as the nodes existed,
 * so the dry passthrough was heard. The old chain must stay live until every
 * new node processes.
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
const created: Array<{ isWasmReady: boolean }> = [];
vi.mock('../../InstrumentFactory', () => ({
  InstrumentFactory: {
    createEffect: async () => {
      const node = { isWasmReady: false, connect() {}, disconnect() {}, dispose() {} };
      created.push(node);
      setTimeout(() => { node.isWasmReady = true; }, 60); // worklet posts 'ready' later
      return node;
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
vi.mock('../../../stores/useAudioStore', () => ({
  useAudioStore: { getState: () => ({ presetGainCompensationDb: 0, masterEffects: [] }) },
}));

import { rebuildMasterEffects, type MasterEffectsContext } from '../MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (id: string): EffectConfig => ({ id, type: 'Maximizer', category: 'wasm', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig);

describe('a master FX rebuild never plays the dry passthrough', () => {
  it('keeps the old chain until every new WASM effect is ready', { timeout: 30_000 }, async () => {
    let readyAtSwap: boolean[] = [];
    const input = { connect: vi.fn(), disconnect: vi.fn(() => { readyAtSwap = created.map((n) => n.isWasmReady); }) };
    const ctx = {
      masterEffectsInput: input,
      blepInput: {},
      masterEffectsNodes: [],
      masterEffectConfigs: new Map(),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    await rebuildMasterEffects(ctx, [fx('eq'), fx('maximizer')]);

    expect(created).toHaveLength(2);
    expect(readyAtSwap).toEqual([true, true]);
  });

  // Page reload (2026-12-17: "loud at song start but only after reload of page"):
  // the restored chain's first build has no old chain to keep, only the dry link
  // from engine construction. Play pressed while the effects are still being
  // created must hear nothing, not the dry song.
  it('cuts the dry link while the first chain after page load is being built', { timeout: 30_000 }, async () => {
    const blepInput = {};
    let dryLinked = true; // engine construction: input -> blepInput
    const input = {
      connect: vi.fn((dest: unknown) => { if (dest === blepInput) dryLinked = true; }),
      disconnect: vi.fn((dest?: unknown) => { if (dest === undefined || dest === blepInput) dryLinked = false; }),
    };
    const ctx = {
      masterEffectsInput: input,
      blepInput,
      masterEffectsNodes: [],
      masterEffectConfigs: new Map(),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    const build = rebuildMasterEffects(ctx, [fx('maximizer')]);
    await new Promise((r) => setTimeout(r, 20)); // effect created, worklet not ready yet
    expect(dryLinked).toBe(false);
    await build;
  });

  // Owner retest of the case above failed (MASTER-FX-RELOAD-2): the store is
  // empty when the playback hook mounts, so the first build is the EMPTY chain
  // and wires the dry link; the restored project's effects come in a later
  // build, which kept that dry link live as its "old chain".
  it('cuts the dry link when restored effects follow an empty first build', { timeout: 30_000 }, async () => {
    const blepInput = {};
    let dryLinked = true;
    const input = {
      connect: vi.fn((dest: unknown) => { if (dest === blepInput) dryLinked = true; }),
      disconnect: vi.fn((dest?: unknown) => { if (dest === undefined || dest === blepInput) dryLinked = false; }),
    };
    const ctx = {
      masterEffectsInput: input,
      blepInput,
      masterEffectsNodes: [],
      masterEffectConfigs: new Map(),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    await rebuildMasterEffects(ctx, []); // mount, store not restored yet
    expect(dryLinked).toBe(true);
    const build = rebuildMasterEffects(ctx, [fx('maximizer')]); // project restored
    await new Promise((r) => setTimeout(r, 20));
    expect(dryLinked).toBe(false);
    // Restore superseded by an empty chain: the input must not stay cut.
    await rebuildMasterEffects(ctx, []);
    expect(dryLinked).toBe(true);
    await build;
    expect(dryLinked).toBe(true);
  });

  it('keeps the dry link while a song plays and the first effect is added', { timeout: 30_000 }, async () => {
    const blepInput = {};
    let dryLinked = true;
    const input = {
      connect: vi.fn((dest: unknown) => { if (dest === blepInput) dryLinked = true; }),
      disconnect: vi.fn((dest?: unknown) => { if (dest === undefined || dest === blepInput) dryLinked = false; }),
    };
    const ctx = {
      masterEffectsInput: input,
      blepInput,
      masterEffectsNodes: [],
      masterEffectConfigs: new Map(),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: true,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    const build = rebuildMasterEffects(ctx, [fx('maximizer')]);
    await new Promise((r) => setTimeout(r, 20));
    expect(dryLinked).toBe(true);
    await build;
  });
});
