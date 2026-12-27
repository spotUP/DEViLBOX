/**
 * In a shared session only patterns, order and BPM went to the other person: a turned instrument knob, a new
 * instrument, the speed and the mixer stayed on one side after the first copy of the song.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, EffectConfig } from '@/types/instrument';
import type { CollaborationClient } from '../CollaborationClient';
import type { DataChannelMsg } from '../types';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ChannelEffectsManager', () => {
  const manager = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getChannelEffectsManager: () => manager };
});

import '@/stores/useCursorStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { useTransportStore } from '@/stores/useTransportStore';
import { applyRemotePatch, startSongSync, stopSongSync } from '../SongSyncLayer';

const instrument = (id: number, over: Partial<InstrumentConfig> = {}): InstrumentConfig => ({
  id, name: `Voice ${id}`, type: 'synth', synthType: 'Synth', volume: -6, pan: 0, effects: [],
  envelope: { attack: 10, decay: 200, sustain: 50, release: 300 }, ...over,
} as InstrumentConfig);
const echo = (id: string, wet: number): EffectConfig =>
  ({ id, category: 'tonejs', type: 'Delay', enabled: true, wet, parameters: { time: 20 } });

const instruments = () => useInstrumentStore.getState();
const mixer = () => useMixerStore.getState();
const transport = () => useTransportStore.getState();
let fresh: ReturnType<typeof mixer>;

const load = () => {
  useInstrumentStore.setState({ instruments: [instrument(1), instrument(2)], currentInstrumentId: 1 });
  useMixerStore.setState({ channels: fresh.channels, sendBuses: fresh.sendBuses, groups: [], isSoloing: false, delayCompensation: false });
  transport().setBPM(125);
  transport().setSpeed(6);
};
const settings = () => JSON.parse(JSON.stringify({
  instruments: instruments().instruments, bpm: transport().bpm, speed: transport().speed,
  channels: mixer().channels, buses: mixer().sendBuses, groups: mixer().groups, solo: mixer().isSoloing,
})) as Record<string, unknown>;

const sent: DataChannelMsg[] = [];
const client = { send: (m: DataChannelMsg) => { sent.push(JSON.parse(JSON.stringify(m)) as DataChannelMsg); } } as unknown as CollaborationClient;

/** One side acts, the other gets the messages as they come off the wire, on a copy of the same song. */
function bothSides(act: () => void, prepare: () => void = () => {}) {
  load(); prepare();
  startSongSync(client);
  act();
  vi.advanceTimersByTime(1000);
  stopSongSync();
  const sender = settings();
  const messages = sent.splice(0);
  load(); prepare();
  startSongSync(client);
  for (const m of messages) applyRemotePatch(m);
  const receiver = settings();
  vi.advanceTimersByTime(1000);
  expect(sent, 'nothing is sent back').toEqual([]);
  expect(settings(), 'and nothing changes later').toEqual(receiver);
  return { sender, receiver, messages };
}

describe('tempo, instruments and mixer reach the other person of a session', () => {
  beforeEach(() => { vi.useFakeTimers(); fresh = useMixerStore.getInitialState(); sent.length = 0; });
  afterEach(() => { stopSongSync(); vi.useRealTimers(); });

  const cases: Array<[string, () => void, (() => void)?]> = [
    ['speed and BPM', () => { transport().setSpeed(3); transport().setBPM(140); }],
    ['an instrument value', () => instruments().updateInstrument(2, { volume: -20 })],
    ['a value inside a group of an instrument', () => instruments().updateInstrument(1, { envelope: { attack: 99, decay: 1, sustain: 2, release: 3 } } as Partial<InstrumentConfig>)],
    ['another synth in the same instrument', () => instruments().updateInstrument(1, { name: 'Acid', synthType: 'MonoSynth', envelope: { attack: 5, decay: 6, sustain: 7, release: 8 } })],
    ['a new instrument', () => { instruments().addInstrument(instrument(7)); }],
    ['a deleted instrument', () => instruments().deleteInstrument(2)],
    ['volume, pan, mute and sends of a channel', () => {
      mixer().setChannelVolume(1, 0.25); mixer().setChannelPan(1, -0.5); mixer().setChannelMute(2, true); mixer().setChannelSendLevel(0, 1, 0.75);
    }],
    ['a solo that moves to another channel', () => mixer().setChannelSolo(3, true), () => mixer().setChannelSolo(0, true)],
    ['an added effect', () => mixer().addChannelInsertEffect(0, echo('a', 40))],
    ['a turned effect knob', () => mixer().updateChainEffect({ kind: 'channel', channel: 0 }, 0, { wet: 90, parameters: { time: 70 } }),
      () => useMixerStore.setState((s) => { s.channels[0].insertEffects = [echo('a', 40)]; })],
    ['a new channel group', () => { mixer().addGroup(); mixer().setChannelOutput(0, 1); mixer().updateGroup(1, { volume: 0.5 }); }],
  ];
  for (const [name, act, prepare] of cases) {
    it(name, () => {
      const { sender, receiver, messages } = bothSides(act, prepare);
      expect(messages.length).toBeGreaterThan(0);
      expect(receiver).toEqual(sender);
    });
  }

  it('the instrument the other person works on stays selected when one is added', () => {
    bothSides(() => { instruments().addInstrument(instrument(7)); });
    expect(instruments().currentInstrumentId).toBe(1);
  });

  it('a knob turned for one second sends about ten messages, the last with the final value', () => {
    load();
    startSongSync(client);
    for (let i = 1; i <= 200; i++) { instruments().updateInstrument(1, { volume: -i / 10 }); vi.advanceTimersByTime(5); }
    vi.advanceTimersByTime(200);
    expect(sent.length).toBeGreaterThan(5);
    expect(sent.length).toBeLessThanOrEqual(11);
    expect(sent.at(-1)).toMatchObject({ type: 'instrument', id: 1, changes: { volume: -20 } });
  });

  it('a change made here that still waits goes out when the other person sends one', () => {
    load();
    startSongSync(client);
    instruments().updateInstrument(1, { volume: -30 });
    applyRemotePatch({ type: 'speed', value: 4 });
    expect(sent).toMatchObject([{ type: 'instrument', id: 1, changes: { volume: -30 } }]);
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
    expect(transport().speed).toBe(4);
  });

  it('binary data of an instrument arrives as binary data', () => {
    const patchData = new Uint8Array([1, 2, 250]).buffer;
    bothSides(() => instruments().updateInstrument(1, { sunvox: { patchData, patchName: 'x' } } as unknown as Partial<InstrumentConfig>));
    const got = (instruments().instruments[0] as unknown as { sunvox: { patchData: ArrayBuffer } }).sunvox.patchData;
    expect([...new Uint8Array(got)]).toEqual([1, 2, 250]);
  });

  it('sample data that did not change is sent once, and the decoded buffer stays with its sample only', () => {
    const url = `data:audio/wav;base64,${'A'.repeat(64)}`;
    const sample = (more: object) => ({ sample: { url, loopStart: 0, ...more } }) as unknown as Partial<InstrumentConfig>;
    const { messages } = bothSides(() => instruments().updateInstrument(1, sample({ loopStart: 5 })), () => instruments().updateInstrument(1, sample({})));
    expect(JSON.stringify(messages).split(url)).toHaveLength(2);

    const buffer = new ArrayBuffer(4);
    const mine = () => instruments().instruments[0].sample as unknown as { url: string; loopStart: number; audioBuffer?: ArrayBuffer };
    instruments().updateInstrument(1, sample({ audioBuffer: buffer }));
    applyRemotePatch({ type: 'instrument', id: 1, changes: { sample: { url, loopStart: 7 } }, removed: [], added: false, from: { sample: { loopStart: 5 } } });
    expect([mine().loopStart, mine().audioBuffer]).toEqual([7, buffer]);
    applyRemotePatch({ type: 'instrument', id: 1, changes: { sample: { url: 'data:,b', loopStart: 7 } }, removed: [], added: false, from: { sample: { url } } });
    expect([mine().url, mine().audioBuffer]).toEqual(['data:,b', undefined]);
  });

  it('a message of a newer version changes nothing', () => {
    load();
    startSongSync(client);
    const before = settings();
    expect(() => applyRemotePatch({ type: 'from_the_future', value: 1 } as unknown as DataChannelMsg)).not.toThrow();
    expect(settings()).toEqual(before);
  });

  it('edits made before the first copy of the song stay out of it, in both directions', () => {
    load();
    startSongSync(client, true);
    transport().setSpeed(3);
    useTrackerStore.getState().setCell(0, 0, { note: 40 });
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([]);
    applyRemotePatch({ type: 'speed', value: 9 });
    expect(transport().speed).toBe(3);
  });
});
