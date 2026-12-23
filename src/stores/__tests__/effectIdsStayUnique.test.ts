/**
 * Every stored effect has an id of its own (FIL4-SHARED-ID, 2026-12-23). Live nodes are found by
 * id: two EQs added in the channel effects dialog had none, shared a node, and one editor moved both.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

const { live } = vi.hoisted(() => ({ live: [] as { id?: string }[] }));
vi.mock('../../engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({
    addEffect: async (_key: number, fx: { id?: string }) => { live.push(fx); }, removeEffect: () => {}, getEffects: () => [],
  }),
}));
vi.mock('../../engine/ToneEngine', async (importOriginal) => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) });
  return { ...(await importOriginal<typeof import('../../engine/ToneEngine')>()), getToneEngine: () => engine };
});

import { useAudioStore } from '../useAudioStore';
import { useInstrumentStore } from '../useInstrumentStore';
import { useMixerStore, type MixerSnapshot } from '../useMixerStore';
import { resetStore } from './_harness';

const eq = (id?: string): EffectConfig =>
  ({ ...(id === undefined ? {} : { id }), category: 'wasm', type: 'Fil4EQ', enabled: true, wet: 100, parameters: {} }) as EffectConfig;
const mixer = () => useMixerStore.getState();
const bank = () => useInstrumentStore.getState();
const expectOwnIds = (effects: readonly { id?: string }[], count: number) => {
  expect(effects).toHaveLength(count);
  expect(effects.every((e) => typeof e.id === 'string' && e.id.length > 0)).toBe(true);
  expect(new Set(effects.map((e) => e.id)).size).toBe(count);
};
const mixerEffects = () => [
  ...mixer().channels.flatMap((c) => c.insertEffects), ...mixer().groups.flatMap((g) => g.insertEffects), ...mixer().sendBuses.flatMap((b) => b.effects),
];
const instrumentEffects = () => bank().instruments.flatMap((i) => i.effects);

describe('effects never share an id', () => {
  beforeEach(() => { mixer().resetInsertEffects(); resetStore(useInstrumentStore); live.length = 0; });

  it('effects added to a channel, a group and a send without an id', () => {
    mixer().addGroup();
    mixer().addChainEffect({ kind: 'channel', channel: 0 }, eq());
    mixer().addChainEffect({ kind: 'channel', channel: 1 }, eq());
    mixer().addChainEffect({ kind: 'group', id: 1 }, eq());
    mixer().addChainEffect({ kind: 'send', bus: 0 }, eq());
    expectOwnIds(mixerEffects(), 4);
    expectOwnIds(live, 4);
    expect(live.map((e) => e.id).sort()).toEqual(mixerEffects().map((e) => e.id).sort());
  });

  it('one preset loaded on two channels', () => {
    for (const ch of [0, 1]) mixer().loadChannelInsertPreset(ch, [eq('a'), eq('b')]);
    expectOwnIds(mixerEffects(), 4);
    expectOwnIds(live, 4);
  });

  it('an older song: missing and repeated ids get one, the first use keeps its id', () => {
    const channels = mixer().getInitialState().channels.slice(0, 3).map((c, i) => ({ ...c, insertEffects: [[eq()], [eq('x')], [eq('x'), eq()]][i] }));
    mixer().loadMixerState({ channels, sendBuses: [{ name: 'A', volume: 1, muted: false, effects: [eq('x')] }] } as unknown as MixerSnapshot);
    expectOwnIds(mixerEffects(), 5);
    expectOwnIds(live, 5);
    expect(mixer().channels[1].insertEffects[0].id).toBe('x');
  });

  it('a master chain from a file', () => {
    useAudioStore.getState().setMasterEffects([eq(), eq(), eq('x'), eq('x')]);
    expectOwnIds(useAudioStore.getState().masterEffects, 4);
    expect(useAudioStore.getState().masterEffects[2].id).toBe('x');
  });

  it('instruments: loaded, cloned, created, changed and from a preset', async () => {
    bank().loadInstruments([
      { id: 1, name: 'a', synthType: 'Synth', effects: [eq('x'), eq()] }, { id: 2, name: 'b', synthType: 'Synth', effects: [eq('x'), eq()] },
    ] as never, { skipPreload: true });
    await Promise.resolve();
    expectOwnIds(instrumentEffects(), 4);
    expect(bank().instruments[0].effects[0].id).toBe('x');

    bank().cloneInstrument(1);
    expectOwnIds(instrumentEffects(), 6);
    bank().createInstrument({ synthType: 'Synth', effects: [eq('x')] });
    expectOwnIds(instrumentEffects(), 7);
    bank().addInstrument({ ...bank().instruments[0], id: 9 });
    expectOwnIds(instrumentEffects(), 9);

    const kept = bank().instruments[0].effects.map((e) => e.id);
    bank().updateInstrument(1, { effects: [...bank().instruments[0].effects] });
    expect(bank().instruments[0].effects.map((e) => e.id)).toEqual(kept); // its own ids stay: lanes and undo use them
    bank().updateInstrument(2, { effects: [eq('x'), eq('y')] });
    bank().loadPreset({ config: { synthType: 'Synth', effects: [eq('x'), eq('y')] } } as never, 9);
    expectOwnIds(instrumentEffects(), 9);
  });
});
