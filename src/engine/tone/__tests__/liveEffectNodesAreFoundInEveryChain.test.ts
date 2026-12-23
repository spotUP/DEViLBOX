/**
 * An open effect editor finds its effect's nodes and scope in every place the
 * effect can run. Only master and instrument effects were found, so a Fil4 EQ
 * on a mixer group never left "Initialising EQ" and its scopes stayed flat.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({ hasReplacedInstruments: false }) }));
vi.mock('@utils/audio-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@utils/audio-context')>()),
  getNativeAudioNode: (n: unknown) => n,
}));
const made = vi.hoisted(() => ({ node: null as unknown }));
vi.mock('../../factories/EffectFactory', () => ({ createEffect: async () => made.node }));
vi.mock('../connectAudio', () => ({ connectAudio: () => {} }));
vi.mock('tone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('tone')>()),
  Gain: class { connect() {} disconnect() {} dispose() {} },
}));
const routed = vi.hoisted(() => ({ mgr: null as unknown }));
vi.mock('../ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ChannelRoutedEffects')>()),
  getChannelRoutedEffectsManager: () => routed.mgr,
}));

import { getChannelEffectsManager } from '../../ChannelEffectsManager';
import { _setSoundingForTest } from '../../audio/signalPresence';
import { chainKey } from '@/lib/mixer/mixerRouting';
import { ChannelRoutedEffectsManager } from '../ChannelRoutedEffects';
import { getInstrumentEffectNodes } from '../InstrumentEffectsChain';
import { getLiveEffectNodes, getRoutedEffectAnalysers } from '../liveEffectNodes';

const FX = { id: 'fx', category: 'wasm', type: 'Fil4EQ', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;
const newNode = () => {
  const context = { createAnalyser: () => ({}) };
  const end = () => ({ context, connect: vi.fn(), disconnect: vi.fn() });
  return { input: end(), output: end(), dispose() {} };
};
const slot = (node: unknown) => ({ effectConfigs: [FX], effectNodes: [node] });
const setSlots = (slots: unknown[]) => {
  const mgr = Object.create(ChannelRoutedEffectsManager.prototype) as ChannelRoutedEffectsManager;
  (mgr as unknown as { slots: unknown[] }).slots = slots;
  routed.mgr = mgr;
};

beforeEach(() => { getChannelEffectsManager().disposeAll(); routed.mgr = null; });

describe('live nodes of an effect', () => {
  it.each([
    ['channel', chainKey({ kind: 'channel', channel: 2 })],
    ['group', chainKey({ kind: 'group', id: 1 })],
    ['send', chainKey({ kind: 'send', bus: 0 })],
  ])('finds a mixer %s effect and its scope', async (_kind, key) => {
    const node = newNode();
    made.node = node;
    await getChannelEffectsManager().addEffect(key, FX);
    expect(getLiveEffectNodes('fx', undefined, [])).toEqual([node]);
    expect(getLiveEffectNodes('other', undefined, [])).toEqual([]);

    _setSoundingForTest(true);
    const scope = getRoutedEffectAnalysers('fx', [])!;
    expect(node.input.connect).toHaveBeenCalledWith(scope.pre);
    expect(node.output.connect).toHaveBeenCalledWith(scope.post);
    // The next frame reads the same taps.
    expect(getRoutedEffectAnalysers('fx', [])).toBe(scope);
    expect(node.input.connect).toHaveBeenCalledTimes(1);
    _setSoundingForTest(false);
    expect(getRoutedEffectAnalysers('other', [])).toBeNull();
  });

  it('finds the copy in every slot and every instrument instance, without the gain wrapper', () => {
    const [a, b, c] = [newNode(), newNode(), newNode()];
    setSlots([null, slot(a), slot({ _innerEffect: b })]);
    const instruments = new Map([['65536:fx', { node: c }], ['65536:fx2', { node: newNode() }]]);
    expect(getLiveEffectNodes('fx', undefined, getInstrumentEffectNodes(instruments as never, 'fx'))).toEqual([a, b, c]);
  });
});
