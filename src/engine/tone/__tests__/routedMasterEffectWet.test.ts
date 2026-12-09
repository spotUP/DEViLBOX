/**
 * The mix knob of a master effect aimed at channels changes the sound.
 *
 * Owner, 2026-12-09: Chip Metal on aces_high.ahx, every effect off but
 * SwedishChainsaw (channelRole 'nonDrums'): turning its mix knob "seems dead".
 * A channel-aimed master effect runs in an isolation slot, not in the master
 * chain, and updateMasterEffectParams only looked in the chain: the knob never
 * reached the node. The slot update also only knew Tone Signal wet, while the
 * WASM effects (SwedishChainsaw, MoogFilter, MVerb...) have a plain number.
 */
import { describe, it, expect, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ hasReplacedInstruments: false }) }));

const routed = vi.hoisted(() => ({ mgr: null as unknown }));
vi.mock('../ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ChannelRoutedEffects')>()),
  getChannelRoutedEffectsManager: () => routed.mgr,
}));

import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';
import { updateMasterEffectParams, type MasterEffectsContext } from '../MasterEffectsChain';

const CHAINSAW = (wet: number): EffectConfig => ({
  id: 'fx-chainsaw', category: 'wasm', type: 'SwedishChainsaw', enabled: true, wet,
  channelRole: 'nonDrums', parameters: { volume: 50 },
} as EffectConfig);

/** A manager holding one slot (channels 1-3) running a number-wet effect, as SwedishChainsaw has. */
function managerWithSlot() {
  const node = { wet: 0.65, input: {}, output: {}, dispose() {} };
  const mgr = Object.create(ChannelRoutedEffectsManager.prototype) as ChannelRoutedEffectsManager;
  (mgr as unknown as { slots: unknown[] }).slots = [{
    slotIndex: 0, channels: [1, 2, 3], channelMask: 0b1110,
    effectConfigs: [CHAINSAW(65)], effectNodes: [node], outputGain: {}, stripJunction: null,
  }];
  return { mgr, node };
}

describe('mix knob of a channel-aimed master effect', () => {
  it('reaches the effect in its isolation slot', () => {
    const { mgr, node } = managerWithSlot();
    routed.mgr = mgr;
    const ctx = { masterEffectConfigs: new Map() } as unknown as MasterEffectsContext;
    updateMasterEffectParams(ctx, 'fx-chainsaw', CHAINSAW(0));
    expect(node.wet).toBe(0);
    updateMasterEffectParams(ctx, 'fx-chainsaw', CHAINSAW(100));
    expect(node.wet).toBe(1);
  });

  it('leaves slots alone for an effect they do not run', () => {
    const { mgr, node } = managerWithSlot();
    expect(mgr.updateRoutedMasterEffect({ ...CHAINSAW(0), id: 'other' })).toBe(false);
    expect(node.wet).toBe(0.65);
  });
});
