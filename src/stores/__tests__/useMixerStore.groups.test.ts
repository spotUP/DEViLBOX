import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { chains, sendLevels, applied } = vi.hoisted(() => ({
  chains: new Map<number, unknown[]>(), sendLevels: new Map<string, number>(), applied: vi.fn(),
}));
vi.mock('../../engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({
    addEffect: async (key: number, fx: unknown) => { chains.set(key, [...(chains.get(key) ?? []), fx]); },
    removeEffect: (key: number, i: number) => { chains.get(key)?.splice(i, 1); },
    getEffects: (key: number) => chains.get(key) ?? [],
  }),
}));
vi.mock('../../engine/SendBusManager', () => ({
  getSendBusManager: () => ({
    setSendLevel: (ch: number, bus: number, l: number) => { sendLevels.set(`${ch}-${bus}`, l); },
    setBusVolume: () => {}, setBusMute: () => {},
  }),
}));
const mutes = vi.hoisted(() => new Map<number, boolean>());
vi.mock('../../engine/ToneEngine', () => ({
  getToneEngine: () => ({
    applyMixerRouting: applied, setChannelMute: (ch: number, m: boolean) => { mutes.set(ch, m); },
    setMixerChannelVolume: () => {}, setMixerChannelPan: () => {},
  }),
}));

import { useMixerStore } from '../useMixerStore';
import type { EffectConfig } from '@typedefs/instrument';

const fx = (id: string): EffectConfig => ({ id, category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: {} }) as unknown as EffectConfig;
const m = () => useMixerStore.getState();

describe('mixer groups in the store', () => {
  beforeEach(() => { m().resetInsertEffects(); m().resetChannelStrips(); applied.mockClear(); chains.clear(); sendLevels.clear(); });

  it('group mute and solo reach the channels in it', () => {
    m().addGroup();
    m().setChannelOutput(0, 1);
    m().updateGroup(1, { muted: true });
    expect([mutes.get(0), mutes.get(1)]).toEqual([true, false]);
    m().updateGroup(1, { muted: false, soloed: true });
    expect([mutes.get(0), mutes.get(1), m().isSoloing]).toEqual([false, true, true]);
    m().setChannelSolo(1, true);
    expect([mutes.get(0), mutes.get(1), m().groups[0].soloed]).toEqual([true, false, false]);
  });

  it('removing a group sends its channels to the master and ends its mute', () => {
    m().addGroup();
    m().setChannelOutput(0, 1);
    m().updateGroup(1, { muted: true });
    m().removeGroup(1);
    expect([m().channels[0].outputGroup, mutes.get(0), m().groups.length]).toEqual([null, false, 0]);
  });

  it('takes eight inserts and refuses the ninth, store and audio alike', () => {
    for (let i = 0; i < 9; i++) m().addChannelInsertEffect(0, fx(`${i}`));
    expect([m().channels[0].insertEffects.length, chains.get(0)!.length]).toEqual([8, 8]);
  });

  it('a save made before groups loads with none, six sends and nothing new in use', () => {
    m().loadMixerState({ channels: [{ volume: 0.5, sendLevels: [0, 0, 0, 0] }], sendBuses: [{ name: 'Send A' }] } as never);
    const s = m();
    expect(s.channels[0]).toMatchObject({ volume: 0.5, outputGroup: null, sendLevels: [0, 0, 0, 0, 0, 0] });
    expect([s.groups, s.delayCompensation, s.sendBuses.length]).toEqual([[], false, 6]);
    expect([chains.size, sendLevels.size]).toEqual([0, 0]);
  });

  it('comes back from a song file, in the store and in the audio', () => {
    m().addGroup();
    m().updateGroup(1, { name: 'Drums', volume: 0.7, pan: -0.2 });
    m().setChannelOutput(3, 1);
    m().addChainEffect({ kind: 'group', id: 1 }, fx('g'));
    m().addChainEffect({ kind: 'send', bus: 5 }, fx('s'));
    m().addChannelInsertEffect(3, fx('c'));
    m().setChannelSendLevel(3, 5, 0.4);
    m().setDelayCompensation(true);
    const { channels, sendBuses, groups, delayCompensation } = m();
    const saved = JSON.parse(JSON.stringify({ channels, sendBuses, groups, delayCompensation }));
    m().resetInsertEffects();
    expect([m().groups.length, m().channels[3].outputGroup, chains.get(3)!.length]).toEqual([0, null, 0]);
    chains.delete(1001); // MixerGroupBuses.prune drops a removed group's chain; it is mocked here
    m().loadMixerState(saved);
    expect({ ch: m().channels[3], groups: m().groups, on: m().delayCompensation }).toEqual({ ch: channels[3], groups, on: true });
    expect([chains.get(3), chains.get(1001), chains.get(2005)].map((c) => c?.length)).toEqual([1, 1, 1]);
    expect(sendLevels.get('3-5')).toBe(0.4);
  });

  it('a channel cannot be sent to a group that does not exist, and a file cannot name one', () => {
    m().setChannelOutput(0, 7);
    expect(m().channels[0].outputGroup).toBeNull();
    m().loadMixerState({ channels: [{ outputGroup: 7 }] });
    expect(m().channels[0].outputGroup).toBeNull();
  });

  it('the song snapshot stores groups and delay compensation', () => {
    const s = readFileSync(resolve(__dirname, '../../lib/song/snapshotSong.ts'), 'utf8');
    expect(s).toMatch(/groups: useMixerStore/);
    expect(s).toMatch(/delayCompensation: useMixerStore/);
  });
});
