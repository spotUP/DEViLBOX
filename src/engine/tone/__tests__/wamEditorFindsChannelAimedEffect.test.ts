/**
 * The WAM editor finds a master effect aimed at channels, and its mix knob works.
 *
 * Owner, 2026-12-16: "the vox amp 30 fx doesnt work". A master effect aimed at
 * channels (selectedChannels / channelRole) runs in an isolation slot, but
 * getMasterEffectNode only read the master chain, so WAMEffectEditor never found
 * the node: no plugin GUI, no controls. WAMEffectNode also had no `wet`, so
 * setEffectWet (mix knob, slot rebuild) skipped every WAM effect.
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
import { getMasterEffectNode, type MasterEffectsContext } from '../MasterEffectsChain';
import { setEffectWet } from '../EffectParameterEngine';
import { WAMEffectNode } from '../../wam/WAMEffectNode';

const VOX = {
  id: 'fx-vox', category: 'wam', type: 'WAMVoxAmp', enabled: true, wet: 100,
  selectedChannels: [0], parameters: {},
} as unknown as EffectConfig;

describe('Vox AC30 master effect aimed at a channel', () => {
  it('is found by the editor in its isolation slot', () => {
    const node = { input: {}, output: {}, dispose() {} };
    const mgr = Object.create(ChannelRoutedEffectsManager.prototype) as ChannelRoutedEffectsManager;
    (mgr as unknown as { slots: unknown[] }).slots = [null, {
      slotIndex: 1, channels: [0], channelMask: 1,
      effectConfigs: [VOX], effectNodes: [node], outputGain: {}, stripJunction: null,
    }];
    routed.mgr = mgr;
    const ctx = { masterEffectConfigs: new Map() } as unknown as MasterEffectsContext;
    expect(getMasterEffectNode(ctx, 'fx-vox')).toBe(node);
    expect(getMasterEffectNode(ctx, 'other')).toBeNull();
  });

  it('takes the mix knob through setEffectWet', () => {
    const calls: number[] = [];
    const node = Object.create(WAMEffectNode.prototype) as WAMEffectNode;
    Object.assign(node, { _wet: 1, setWet: (w: number) => calls.push(w) });
    setEffectWet(node, 0.3);
    expect(calls).toEqual([0.3]);
  });
});
