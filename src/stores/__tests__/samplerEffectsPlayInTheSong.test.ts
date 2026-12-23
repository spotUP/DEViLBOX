/**
 * Owner 2026-12-23: a Sampler's effects were heard from the keyboard and not in the song. Real mixer store,
 * slot manager and LibopenmptEngine; the worklet port records what the player is asked to do.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const made = vi.hoisted(() => ({ types: [] as string[], updates: [] as unknown[] }));
vi.mock('@/engine/factories/EffectFactory', () => ({
  createEffect: vi.fn(async (c: { type: string }) => { made.types.push(c.type); return { input: {}, output: {}, connect() {}, disconnect() {}, dispose() {} }; }),
}));
vi.mock('@/engine/tone/connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('@/engine/tone/EffectParameterEngine', async (orig) => ({ ...(await orig<object>()), setEffectWet: vi.fn(),
  applyEffectParametersDiff: vi.fn((_n: unknown, _t: string, changed: unknown) => { made.updates.push(changed); }) }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({
  masterEffectsInput: 'master', rebuildMasterEffects: async () => undefined, setChannelStripDestination: () => undefined, rebuildInstrumentEffects: async () => undefined, setInstrumentVolume: () => undefined }) }));

import { connectAudio } from '@/engine/tone/connectAudio';
import { getChannelRoutedEffectsManager, setPlayingIsolationEngine } from '@/engine/tone/ChannelRoutedEffects';
import { LibopenmptEngine } from '@/engine/libopenmpt/LibopenmptEngine';
import { rebuildWasmEffectsNow, useMixerStore } from '../useMixerStore';
import { useInstrumentStore } from '../useInstrumentStore';
import { useTrackerStore } from '../useTrackerStore';

const fx = (id: string, enabled = true, time = 375) => ({ id, category: 'tonejs', type: 'FeedbackDelay', enabled, wet: 45, parameters: { time } });
const inst = (id: number, synthType: string, ...effects: unknown[]) => ({ id, name: `i${id}`, type: 'sample', synthType, effects });
const instruments = (...list: unknown[]) => useInstrumentStore.setState({ instruments: list as never });
const inserts = (...effects: unknown[]) => useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 0 ? { ...c, insertEffects: effects as never } : c)) }));

let posted: { cmd: string; val: Record<string, unknown> }[] = [];
const added = () => posted.filter((m) => m.cmd === 'addIsolation').map((m) => m.val);
const gain = () => ({ gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} });

let engine: LibopenmptEngine;
beforeEach(async () => {
  setPlayingIsolationEngine(null);
  getChannelRoutedEffectsManager()?.teardown();
  inserts();
  instruments();
  useTrackerStore.setState({ patterns: [{ id: 'p', name: 'p', length: 1, channels: [{ rows: [{ note: 49, instrument: 9 }] }, { rows: [{ note: 49, instrument: 10 }] }] }] as never });
  engine = Object.create(LibopenmptEngine.prototype) as LibopenmptEngine;
  Object.assign(engine, {
    _available: true, _isolationSlotMasks: Array(16).fill(null),
    context: { createGain: gain, currentTime: 0, sampleRate: 48000 },
    workletNode: { connect() {}, disconnect() {}, port: { postMessage: (m: never) => { posted.push(m); } } },
  });
  setPlayingIsolationEngine(engine);
  await new Promise((r) => setTimeout(r, 120));
  posted = []; made.types = []; made.updates = [];
  vi.mocked(connectAudio).mockClear();
});

describe('the volume of a Sampler in the song', () => {
  it('reaches the notes the module player sounds, and moves with the knob', async () => {
    instruments({ ...inst(9, 'Sampler'), volume: -10 }, { ...inst(10, 'Sampler'), volume: -10 });
    await rebuildWasmEffectsNow();
    expect(added(), 'untouched instruments keep the direct route').toEqual([]);
    const slots = () => (getChannelRoutedEffectsManager() as unknown as { slots: ({ outputGain: GainNode } | null)[] }).slots;
    useInstrumentStore.getState().updateInstrument(9, { volume: -16 });
    await vi.waitFor(() => expect(added()).toEqual([{ slotIndex: 0, channelMask: -1, only: [9] }]));
    await vi.waitFor(() => expect(slots()[0]?.outputGain.gain.value).toBeCloseTo(0.501, 2));
    posted = [];
    useInstrumentStore.getState().updateInstrumentRealtime(9, { volume: -30 });
    await vi.waitFor(() => expect(slots()[0]?.outputGain.gain.value).toBeCloseTo(0.1, 2));
    expect(added(), 'a turning knob does not rebuild the slot').toEqual([]);
  });
});

describe('effects of a Sampler in the song', () => {
  it('take the notes of the instrument, and only those, through the chain', async () => {
    instruments(inst(1, 'TB303', fx('acid')), inst(9, 'Sampler', fx('echo')), inst(10, 'Sampler'));
    await rebuildWasmEffectsNow();
    expect(added()).toEqual([{ slotIndex: 0, channelMask: -1, only: [9] }]);
    expect(made.types).toEqual(['FeedbackDelay']);
  });

  it('leave a song without effects on the route it had', async () => {
    instruments(inst(9, 'Sampler', fx('echo', false)), inst(10, 'Sampler'));
    await rebuildWasmEffectsNow();
    expect(added()).toEqual([]);
  });

  it('come and go while the song plays', async () => {
    instruments(inst(9, 'Sampler', fx('echo')));
    await rebuildWasmEffectsNow();
    posted = [];
    instruments(inst(9, 'Sampler', fx('echo', false)));
    await rebuildWasmEffectsNow();
    expect(posted.filter((m) => m.cmd === 'removeIsolation').map((m) => m.val.slotIndex)).toEqual([0]);
    instruments(inst(9, 'Sampler', fx('echo')));
    await rebuildWasmEffectsNow();
    expect(added()).toEqual([{ slotIndex: 0, channelMask: -1, only: [9] }]);
  });

  it('are still there on the second play', async () => {
    instruments(inst(9, 'Sampler', fx('echo')));
    inserts(fx('insert', true, 100));
    await rebuildWasmEffectsNow();
    const first = added();
    // stop() and play(): the worklet drops its slots.
    (engine as unknown as { _isolationSlotMasks: unknown[] })._isolationSlotMasks.fill(null);
    posted = [];
    await rebuildWasmEffectsNow();
    expect(first).toHaveLength(3);
    expect(added()).toEqual(first);
  });

  it('come before the effects of the channel, and no note is in two slots', async () => {
    instruments(inst(9, 'Sampler', fx('echo')));
    inserts(fx('insert', true, 100));
    await rebuildWasmEffectsNow();
    expect(added()).toEqual([
      { slotIndex: 0, channelMask: 1, without: [9] },
      { slotIndex: 1, channelMask: ~1, only: [9] },
      { slotIndex: 2, channelMask: 1, only: [9] },
    ]);
    const channelInput = getChannelRoutedEffectsManager().getSlotForChannel(0)!.outputGain;
    expect(vi.mocked(connectAudio).mock.calls.some(([, to]) => to === (channelInput as never)), 'the echo plays into the channel slot').toBe(true);
  });

  it('share a slot when equal, and split when one is edited', async () => {
    instruments(inst(9, 'Sampler', fx('a')), inst(10, 'Sampler', fx('b')));
    await rebuildWasmEffectsNow();
    expect(added()).toEqual([{ slotIndex: 0, channelMask: -1, only: [9, 10] }]);
    posted = [];
    const edited = fx('b', true, 500);
    instruments(inst(9, 'Sampler', fx('a')), inst(10, 'Sampler', edited));
    getChannelRoutedEffectsManager().updateInstrumentSlotEffect(edited as never);
    await vi.waitFor(() => expect(added().map((s) => s.only)).toEqual([[9], [10]]));
    getChannelRoutedEffectsManager().updateInstrumentSlotEffect(fx('b', true, 250) as never);
    expect(made.updates).toEqual([{ time: 250 }]);
  });
});
