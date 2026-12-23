/**
 * Auto FX switched off still played the auto chain (2026-12-10: "doesnt turn
 * off when i switch auto off").
 *
 * The Auto-on rebuild passed its last "am I still the newest?" check, then
 * awaited a store import before wiring its chain in. The Auto-off rebuild ran
 * to the end in that gap and connected the dry path; the stale rebuild then
 * resumed and connected the auto chain on top. A superseded rebuild must never
 * connect anything.
 */
import { describe, it, expect, vi } from 'vitest';

const gate = vi.hoisted(() => {
  let open: () => void = () => {};
  const state = { reached: false };
  const promise = new Promise<void>((r) => { open = r; });
  return { promise, open: () => open(), state };
});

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
  InstrumentFactory: { createEffect: async () => ({ connect() {}, disconnect() {}, dispose() {} }) },
}));
const connections: Array<[unknown, unknown]> = [];
vi.mock('../connectAudio', () => ({ connectAudio: (a: unknown, b: unknown) => { connections.push([a, b]); } }));
vi.mock('@utils/audio-context', () => ({ getNativeAudioNode: () => null }));
const graphInput = { name: 'auto-graph-input' };
vi.mock('../masterFxGraph', () => ({ assembleMasterFxGraph: () => ({ owned: [], input: graphInput, output: {}, bassLocked: false }) }));
vi.mock('../ChannelRoutedEffects', () => ({
  refreshChannelIsolation: async () => ({ engine: null }),
  getChannelIsolationSnapshot: () => ({ engine: null }),
  getChannelRoutedEffectsManager: () => null,
}));
vi.mock('../sidechainKey', () => ({ SIDECHAIN_KEY_DRUMS: -2, resolveDrumKeyChannel: () => null, channelRoleTargets: async () => [], onSongChange: () => {} }));
vi.mock('../../audio/signalPresence', () => ({ tapWhileSounding: () => () => {}, tapWhileRead: () => ({ read: () => {}, untap: () => {} }) }));
vi.mock('../EffectParameterEngine', () => ({ setEffectWet: () => {} }));
// The store module loads slowly the first time (a cold dynamic import).
vi.mock('../../../stores/useAudioStore', async () => {
  gate.state.reached = true;
  await gate.promise;
  return { useAudioStore: { getState: () => ({ presetGainCompensationDb: 0, masterEffects: [] }) } };
});

import { rebuildMasterEffects, type MasterEffectsContext } from '../MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (id: string): EffectConfig => ({ id, type: 'Reverb', category: 'tonejs', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('a superseded master FX rebuild never connects its chain', () => {
  // Cold dynamic imports in the rebuild can take seconds on a busy machine.
  it('Auto off during the Auto-on wiring leaves the dry path, not the auto chain', { timeout: 30_000 }, async () => {
    const input = { connect: vi.fn(), disconnect: vi.fn() };
    // The user's own chain is live when Auto goes on.
    const userNode = { connect() {}, disconnect() {}, dispose() {} };
    const ctx = {
      masterEffectsInput: input,
      blepInput: { name: 'blep' },
      masterEffectsNodes: [userNode],
      masterEffectConfigs: new Map([['user-reverb', { node: userNode, config: fx('user-reverb') }]]),
      masterEffectAnalysers: new Map(),
      masterEffectsRebuildVersion: 0,
      _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {},
      applyEffectParametersDiff: () => {},
      updateBpmSyncedEffects: async () => {},
    } as unknown as MasterEffectsContext;

    const on = rebuildMasterEffects(ctx, [fx('auto-fx-eq'), fx('auto-fx-max')]);
    await vi.waitFor(() => expect(gate.state.reached).toBe(true), { timeout: 10_000 }); // Auto-on held at the store import
    const off = rebuildMasterEffects(ctx, []);
    await vi.waitFor(() => expect(ctx.masterEffectsRebuildVersion).toBe(2), { timeout: 10_000 });
    await flush();
    gate.open();
    await Promise.all([on, off]);

    expect(connections.filter(([from]) => from === input)).toEqual([]);
    expect(input.connect).toHaveBeenLastCalledWith(ctx.blepInput);
  });
});
