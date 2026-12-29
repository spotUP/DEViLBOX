/**
 * Reachability: a standalone native synth (TB303 here) triggered on a tracker
 * channel gets its own instance for that channel, and that instance plays into
 * the channel strip through the channel's synth lane, so channel volume, pan,
 * mute and channel effects reach it. Before this, every native synth shared one
 * instance keyed to channel -1 that played straight into the synthBus, which is
 * why mute and solo did nothing in an all-synth song.
 *
 * The real ToneEngine code runs: triggerNote -> getInstrument (key selection)
 * -> InstrumentFactory -> buildInstrumentEffectChain -> connectNativeSynth ->
 * connectChainOutput -> getInstrumentOutputDestination -> getChannelSynthLane
 * -> triggerAttack. The engine is a prototype instance over fake state; only
 * the audio context plumbing (safe time, per-voice nodes, channel strips, the
 * Signalsmith pitch shifter) is replaced.
 */
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { FakeGain, FakeAudioNode, FakeShift, shifts, nativeOf, factory } = vi.hoisted(() => {
  const sharedContext = { state: 'running' };
  class Param {
    value: number;
    constructor(v: number) { this.value = v; }
    cancelScheduledValues() { /* fake */ }
  }
  class FakeAudioNode {
    connections: unknown[] = [];
    context = sharedContext;
    numberOfOutputs = 1;
    gain = new Param(1);
    connect(n: unknown) { this.connections.push(n); return n; }
    disconnect(n?: unknown) { this.connections = n ? this.connections.filter((c) => c !== n) : []; }
  }
  class FakeGain {
    gain: Param;
    native = new FakeAudioNode();
    connections: unknown[] = [];
    constructor(v = 1) { this.gain = new Param(v); }
    connect(n: unknown) { this.connections.push(n); this.native.connect((n as { native?: FakeAudioNode }).native ?? n); return n; }
    disconnect(n?: unknown) { this.connections = n ? this.connections.filter((c) => c !== n) : []; }
    dispose() { /* fake */ }
  }
  /** Stands in for DeckKeyLock: records the pitch it was asked for, passes audio straight through. */
  class FakeShift {
    input = new FakeGain();
    output = new FakeGain();
    active = false;
    semitones = 0;
    onLatencyChange: (() => void) | null = null;
    constructor() { this.input.connect(this.output); shifts.push(this); }
    setActive(active: boolean) { this.active = active; }
    setPitchSemiTones(semitones: number) { this.semitones = semitones; }
    latencySec() { return this.active ? 0.1 : 0; }
    dispose() { /* fake */ }
  }
  const shifts: FakeShift[] = [];
  const nativeOf = (n: unknown) => (n as { native?: FakeAudioNode })?.native ?? ((n as FakeAudioNode)?.connect ? n : null);
  const factory = { createInstrument: vi.fn(), createEffect: vi.fn() };
  return { FakeGain, FakeAudioNode, FakeShift, shifts, nativeOf, factory };
});

vi.mock('tone', async (importOriginal) => {
  const orig = await importOriginal<typeof import('tone')>();
  return { ...orig, Gain: FakeGain };
});
vi.mock('@utils/audio-context', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@utils/audio-context')>();
  return { ...orig, getNativeAudioNode: nativeOf };
});
vi.mock('../dj/DeckKeyLock', () => ({ DeckKeyLock: FakeShift }));
vi.mock('@/engine/InstrumentFactory', () => ({ InstrumentFactory: factory }));
vi.mock('@/engine/InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));
vi.mock('@/engine/ChannelFilterManager', () => {
  const slots = new Map<number, { input: InstanceType<typeof FakeGain>; output: InstanceType<typeof FakeGain> }>();
  const slot = (id: number) => {
    let s = slots.get(id);
    if (!s) { s = { input: new FakeGain(), output: new FakeGain() }; s.input.connect(s.output); slots.set(id, s); }
    return s;
  };
  return {
    getChannelFilterManager: () => ({
      getInput: (id: number) => slot(id).input,
      getOutput: (id: number) => slot(id).output,
    }),
  };
});

import { ToneEngine } from '../ToneEngine';
import { D50Synth } from '../d50/D50Synth';
import { perChannelInstanceChannels } from '../perChannelNativeSynths';
import { SynthRegistry } from '../registry/SynthRegistry';

type FakeGainNode = InstanceType<typeof FakeGain>;

const key = (id: number, ch: number) => (id << 16) | (ch & 0xFFFF);
const SHARED = 0xFFFF;

function fakeInstrument() {
  const output = new FakeAudioNode();
  return { output, triggerAttack: vi.fn(), triggerRelease: vi.fn(), dispose: vi.fn() };
}

/** Depth-first: does `from` reach `to` over fake connections (Tone or native)? */
function reaches(from: unknown, to: unknown, seen = new Set<unknown>()): boolean {
  if (from === to) return true;
  if (!from || seen.has(from)) return false;
  seen.add(from);
  const node = from as { connections?: unknown[]; native?: unknown };
  for (const next of node.connections ?? []) if (reaches(next, to, seen)) return true;
  return node.native ? reaches(node.native, to, seen) : false;
}

/** A ToneEngine over fake state: real prototype methods, fake audio plumbing. */
function makeEngine() {
  shifts.length = 0;
  // Strips keyed by channel: the lane enters at `join`, after the voice delay.
  const strips = new Map<number, FakeGainNode>();
  type Strip = { input: FakeGainNode; voiceDelay: { delayTime: { value: number } }; join: FakeGainNode; channel: FakeGainNode; scope: FakeGainNode; rms: number };
  const stripFor = (ch: number) => {
    let join = strips.get(ch);
    if (!join) {
      join = new FakeGain();
      strips.set(ch, join);
      Map.prototype.set.call(channelOutputs, ch, { input: new FakeGain(), voiceDelay: { delayTime: { value: 0 } }, join, channel: new FakeGain(), scope: new FakeGain(), untapScope: () => undefined, rms: 0 });
    }
    return join;
  };
  // Strips build on first touch, as the real getChannelOutput does, but out of fakes.
  const channelOutputs = new (class extends Map<number, Strip> {
    override has(ch: number) { stripFor(ch); return true; }
    override get(ch: number) { stripFor(ch); return super.get(ch); }
  })();
  const synthBusPitchShift = new FakeShift();
  const state = {
    instruments: new Map(),
    instrumentSynthTypes: new Map(),
    instrumentEffectChains: new Map(),
    instrumentEffectNodes: new Map(),
    instrumentAnalysers: new Map(),
    instrumentOutputOverrides: new Map(),
    pendingEffectChains: new Map(),
    channelSynthLanes: new Map(),
    activeVoices: new Map(),
    channelMaxVoices: new Map(),
    channelLastNote: new Map(),
    bridgeSlots: new Map(),
    kontaktChannelNotes: new Map(),
    retryingAttack: new Map(),
    masterInput: new FakeGain(),
    pannedStripInput: new FakeGain(),
    nativeVoiceDelay: { delayTime: { value: 0 } },
    synthBus: new FakeGain(),
    amigaPeriodSong: false,
    globalDetuneCents: 0,
    globalPlaybackRate: 1,
    currentPerformanceQuality: 'high',
    _sunvoxOutputConnected: false,
    _nativeContext: undefined,
    _synthPitchRate: 1,
    mixAlignSec: 0,
    groupBuses: { setStripGain: () => { /* no mixer groups */ } },
    _manualSynthGainDb: 0,
    _manualSampleGainDb: 0,
    autoGainSynthCorr: 0,
    autoGainSampleCorr: 0,
    // Plumbing that needs a live audio context, replaced:
    getSafeTime: () => 0,
    stopVoice: () => { /* no voices to stop */ },
    createVoice: (_ch: number, instrument: unknown, note: string) => ({ instrument, note, nodes: { gain: new FakeGain() }, fadeoutStep: 0 }),
    getChannelOutput: stripFor,
    synthBusPitchShift,
  };
  const engine = Object.assign(Object.create(ToneEngine.prototype), state) as ToneEngine;
  // The real `_channelCtx` getter needs the whole engine; the lane only needs the strip table.
  Object.defineProperty(engine, '_channelCtx', { value: { channelOutputs, getChannelOutput: stripFor }, configurable: true });
  return { engine, state, strips, channelOutputs, synthBusPitchShift, stripFor };
}

const tb303 = (id: number): InstrumentConfig => ({ id, name: 'acid', synthType: 'TB303', effects: [] } as unknown as InstrumentConfig);
const fcSynth = (id: number): InstrumentConfig => ({ id, name: 'fc', synthType: 'FCSynth', effects: [] } as unknown as InstrumentConfig);

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('per-channel native synth routing (TB303 on tracker channel 3)', () => {
  it('builds a channel-3 instance that plays through lane 3 into strip 3 and fires the note', async () => {
    factory.createInstrument.mockReset();
    const instruments: ReturnType<typeof fakeInstrument>[] = [];
    factory.createInstrument.mockImplementation(() => { const i = fakeInstrument(); instruments.push(i); return i; });
    const { engine, state, strips } = makeEngine();

    engine.triggerNote(7, 'C4', 0, 0, 1, tb303(7), false, false, 3);
    await state.pendingEffectChains.get(key(7, 3));
    await flush();

    // Sentinel: the note reached the instance.
    expect(instruments).toHaveLength(1);
    expect(instruments[0].triggerAttack).toHaveBeenCalledTimes(1);
    expect(instruments[0].triggerAttack.mock.calls[0][0]).toBe('C4');

    // Keyed per channel, not the shared -1 instance.
    expect(state.instruments.has(key(7, 3))).toBe(true);
    expect(state.instruments.has(key(7, SHARED))).toBe(false);

    // instance.output -> chain output -> lane 3 gain -> strip 3; never synthBus or masterInput.
    const chain = state.instrumentEffectChains.get(key(7, 3)) as { output: FakeGainNode };
    expect(chain).toBeDefined();
    expect(reaches(instruments[0].output, chain.output.native)).toBe(true);
    const lane = state.channelSynthLanes.get(3) as { gain: FakeGainNode; shift: InstanceType<typeof FakeShift> };
    expect(lane).toBeDefined();
    expect(chain.output.connections).toContain(lane.gain);
    expect(reaches(instruments[0].output, strips.get(3)!.native)).toBe(true);
    expect(reaches(instruments[0].output, state.synthBus.native)).toBe(false);
    expect(reaches(instruments[0].output, state.masterInput.native)).toBe(false);

    // A second note on the same channel reuses the instance.
    engine.triggerNote(7, 'D4', 0, 0, 1, tb303(7), false, false, 3);
    expect(instruments).toHaveLength(1);
    expect(instruments[0].triggerAttack).toHaveBeenCalledTimes(2);

    // Another channel gets its own instance and lane.
    engine.triggerNote(7, 'E4', 0, 0, 1, tb303(7), false, false, 5);
    await state.pendingEffectChains.get(key(7, 5));
    expect(instruments).toHaveLength(2);
    expect(state.instruments.has(key(7, 5))).toBe(true);
    expect(reaches(instruments[1].output, strips.get(5)!.native)).toBe(true);
    expect(reaches(instruments[1].output, strips.get(3)!.native)).toBe(false);
  });

  it('lane follows the synth bus gain and the DJ pitch rate', async () => {
    factory.createInstrument.mockReset();
    factory.createInstrument.mockImplementation(fakeInstrument);
    const { engine, state, channelOutputs, synthBusPitchShift } = makeEngine();

    engine.triggerNote(7, 'C4', 0, 0, 1, tb303(7), false, false, 3);
    await state.pendingEffectChains.get(key(7, 3));
    await flush();
    const lane = state.channelSynthLanes.get(3) as { gain: FakeGainNode; shift: InstanceType<typeof FakeShift> };

    engine.setSynthBusGain(-6);
    expect(state.synthBus.gain.value).toBeCloseTo(Math.pow(10, -6 / 20), 6);
    expect(lane.gain.gain.value).toBeCloseTo(Math.pow(10, -6 / 20), 6);

    // One shifter per lane (plus the synth-bus one), inert at pitch 0.
    expect(shifts).toHaveLength(2);
    expect(lane.shift).toBe(shifts[1]);
    expect(lane.shift.active).toBe(false);

    // Pitch -12: the lane shifts by -12 semitones and the strip's voices wait out the bus shifter's latency.
    engine.setSynthBusPitchRate(0.5);
    expect(lane.shift.active).toBe(true);
    expect(lane.shift.semitones).toBeCloseTo(-12, 6);
    expect(synthBusPitchShift.semitones).toBeCloseTo(-12, 6);
    expect(channelOutputs.get(3)!.voiceDelay.delayTime.value).toBeCloseTo(0.1, 6);
    expect(state.nativeVoiceDelay.delayTime.value).toBeCloseTo(0.1, 6);

    // Back to pitch 0: direct wire, no delay.
    engine.setSynthBusPitchRate(1);
    expect(lane.shift.active).toBe(false);
    expect(channelOutputs.get(3)!.voiceDelay.delayTime.value).toBe(0);
    expect(state.nativeVoiceDelay.delayTime.value).toBe(0);
  });

  // Owner 2026-10-20: WobbleBass "sounds terrible when i put wobble bass notes in more than one channel", fine soloed.
  // Its Tone graph has one filter, filter envelope and LFO; a shared instance let channel 1's release cut channel 0's note.
  it('gives WobbleBass one instance per tracker channel', async () => {
    factory.createInstrument.mockReset();
    const instruments: ReturnType<typeof fakeInstrument>[] = [];
    factory.createInstrument.mockImplementation(() => { const i = fakeInstrument(); instruments.push(i); return i; });
    const { engine, state } = makeEngine();
    const wobble = { id: 9, name: 'wobble', synthType: 'WobbleBass', effects: [] } as unknown as InstrumentConfig;

    // A song load preloads per channel; a shared preload would be reused by every channel.
    expect(perChannelInstanceChannels('WobbleBass', new Set([1, 0]))).toEqual([0, 1]);
    engine.getInstrument(9, wobble);
    await state.pendingEffectChains.get(key(9, SHARED));
    engine.triggerNote(9, 'C2', 0, 0, 1, wobble, false, false, 0);
    await state.pendingEffectChains.get(key(9, 0));
    engine.triggerNote(9, 'G2', 0, 0, 1, wobble, false, false, 1);
    await state.pendingEffectChains.get(key(9, 1));

    const played = instruments.filter((i) => i.triggerAttack.mock.calls.length > 0);
    expect(played).toHaveLength(2);
    expect(state.instruments.has(key(9, 0))).toBe(true);
    expect(state.instruments.has(key(9, 1))).toBe(true);
    expect(state.instruments.get(key(9, 0))).not.toBe(state.instruments.get(key(9, 1)));
  });

  // Owner 2026-12-21: WobbleBass ignored the pattern note-off (===) while a released computer key stopped it.
  it('releases a WobbleBass pattern note-off on the tracker channel instance that played the note', async () => {
    factory.createInstrument.mockReset();
    const instruments: ReturnType<typeof fakeInstrument>[] = [];
    factory.createInstrument.mockImplementation(() => { const i = fakeInstrument(); instruments.push(i); return i; });
    const { engine, state } = makeEngine();
    const wobble = { id: 9, name: 'wobble', synthType: 'WobbleBass', effects: [] } as unknown as InstrumentConfig;

    engine.getInstrument(9, wobble);
    await state.pendingEffectChains.get(key(9, SHARED));
    engine.triggerNote(9, 'C2', 0, 0, 1, wobble, false, false, 0);
    await state.pendingEffectChains.get(key(9, 0));
    engine.triggerNoteRelease(9, 'C2', 0.5, wobble, 0);

    const attacked = instruments.filter((i) => i.triggerAttack.mock.calls.length > 0);
    expect(attacked).toHaveLength(1);
    expect(attacked[0].triggerRelease).toHaveBeenCalled();
    expect(attacked[0].triggerRelease.mock.calls[0][0]).toBe('C2');
  });

  // Riddim softsynths round 2, 2026-12-26: a volume command on a row without a note did not lower a ChipSynth. The channel
  // played the preloaded shared instance, whose own chain goes to masterInput past the voice gain and the strip.
  it.each(['ChipSynth', 'DrumMachine', 'Organ', 'PWMSynth', 'StringMachine', 'FormantSynth', 'Wavetable', 'MonoSynth'])(
    'plays a Tone-built %s on a tracker channel from its own instance, never through masterInput', async (synthType) => {
      factory.createInstrument.mockReset();
      const instruments: Array<{ connections: unknown[]; triggerAttack: ReturnType<typeof vi.fn> }> = [];
      factory.createInstrument.mockImplementation(() => {
        const i = Object.assign(new FakeGain(), { triggerAttack: vi.fn(), triggerRelease: vi.fn() });
        instruments.push(i);
        return i;
      });
      const { engine, state } = makeEngine();
      const config = { id: 11, name: 'tone', synthType, effects: [] } as unknown as InstrumentConfig;
      const shared = Object.assign(new FakeGain(), { triggerAttack: vi.fn(), triggerRelease: vi.fn() });
      state.instruments.set(key(11, SHARED), shared); // the preload
      state.instrumentSynthTypes.set(key(11, SHARED), synthType);

      const onChannel = engine.getInstrument(11, config, 3);
      await state.pendingEffectChains.get(key(11, 3));
      expect(onChannel).toBeTruthy();
      expect(onChannel, 'not the shared instance').not.toBe(shared);
      expect(state.instruments.get(key(11, 3))).toBe(onChannel);
      expect(reaches(onChannel, state.masterInput), 'no way past the strip').toBe(false);
      expect(engine.getInstrument(11, config, 5), 'one instance per channel').not.toBe(onChannel);
      expect(engine.getInstrument(11, config), 'the keyboard keeps the shared one').toBe(shared);
      expect(engine.voiceGainCarriesVolume(config, 3)).toBe(true);
    });

  it('keeps pooled chip synths and live-voice channels on the shared instance into synthBus', async () => {
    factory.createInstrument.mockReset();
    const instruments: ReturnType<typeof fakeInstrument>[] = [];
    factory.createInstrument.mockImplementation(() => { const i = fakeInstrument(); instruments.push(i); return i; });
    const { engine, state } = makeEngine();

    // FCSynth plays whole songs from one pooled instance (Phase 1 decision: keep shared).
    engine.triggerNote(8, 'C4', 0, 0, 1, fcSynth(8), false, false, 3);
    await state.pendingEffectChains.get(key(8, SHARED));
    expect(state.instruments.has(key(8, SHARED))).toBe(true);
    expect(state.instruments.has(key(8, 3))).toBe(false);
    expect(reaches(instruments[0].output, state.synthBus.native)).toBe(true);

    // Live voice channel (>= 100) is not a tracker channel: shared instance, synthBus.
    engine.triggerNote(7, 'C4', 0, 0, 1, tb303(7), false, false, 100);
    await state.pendingEffectChains.get(key(7, SHARED));
    expect(state.instruments.has(key(7, SHARED))).toBe(true);
    expect(state.instruments.has(key(7, 100))).toBe(false);
    expect(reaches(instruments[1].output, state.synthBus.native)).toBe(true);
    expect(state.channelSynthLanes.size).toBe(0);
  });
});

/**
 * Owner 2026-10-22: a master effect aimed at a subset of channels did nothing on a
 * generated Up Rough song. UpRoughSoftsynth was missing from the per-channel set, so
 * song load built only the shared instance, which plays into synthBus and bypasses
 * the channel strips that channel-aimed effects are fed from.
 */
describe('Up Rough softsynth reaches its channel strip', () => {
  it('after song-load preload, a note on channel 3 plays into strip 3, not synthBus', async () => {
    factory.createInstrument.mockReset();
    const instruments: ReturnType<typeof fakeInstrument>[] = [];
    factory.createInstrument.mockImplementation(() => { const i = fakeInstrument(); instruments.push(i); return i; });
    vi.spyOn(SynthRegistry, 'knows').mockReturnValue(true);
    vi.spyOn(SynthRegistry, 'get').mockReturnValue({} as never);
    const upr = { id: 7, name: 'bass', synthType: 'UpRoughSoftsynth', effects: [] } as unknown as InstrumentConfig;
    const { engine, state, strips } = makeEngine();

    // Song-load path: preloadInstruments asks instanceChannels() for the keys it builds.
    for (const channel of (engine as any).instanceChannels(upr, new Map([[7, new Set([0, 3])]]))) {
      (engine as any).getInstrument(7, upr, channel);
    }
    await Promise.all([...state.pendingEffectChains.values()]);
    await flush();
    engine.triggerNote(7, 'C4', 0, 0, 1, upr, false, false, 3);
    await Promise.all([...state.pendingEffectChains.values()]);
    await flush();

    const voice = instruments.find((i) => i.triggerAttack.mock.calls.length > 0);
    expect(voice).toBeDefined();
    expect(state.instruments.has(key(7, 3))).toBe(true);
    expect(reaches(voice!.output, strips.get(3)!.native)).toBe(true);
    expect(reaches(voice!.output, state.synthBus.native)).toBe(false);
  });
});

/** Duty Cycle, 2026-12-28: the inserts, pans and sends of the four chip voices did nothing; every chip sounded on synthBus. */
describe('speech chips reach their channel strip', () => {
  it.each(['MAMEVotrax', 'MAMEMEA8000', 'MAMESP0250', 'MAMETMS5220', 'MAMES14001A', 'MAMEVLM5030', 'MAMEHC55516'])(
    '%s on channels 3 and 5 plays in both strips, each from its own instance, after a song load', async (synthType) => {
      factory.createInstrument.mockReset();
      const instruments: (ReturnType<typeof fakeInstrument> & { setTextParam: ReturnType<typeof vi.fn> })[] = [];
      factory.createInstrument.mockImplementation(() => { const i = Object.assign(fakeInstrument(), { setTextParam: vi.fn() }); instruments.push(i); return i; });
      vi.spyOn(SynthRegistry, 'knows').mockReturnValue(true);
      vi.spyOn(SynthRegistry, 'get').mockReturnValue({ create: () => factory.createInstrument() } as never);
      const chip = { id: 7, name: 'robot', synthType, effects: [] } as unknown as InstrumentConfig;
      const { engine, state, strips } = makeEngine();

      for (const channel of (engine as any).instanceChannels(chip, new Map([[7, new Set([5, 3])]]))) (engine as any).getInstrument(7, chip, channel);
      await Promise.all([...state.pendingEffectChains.values()]);
      for (const channel of [3, 5]) engine.triggerNote(7, 'C4', 0, 0, 1, chip, false, false, channel);
      await Promise.all([...state.pendingEffectChains.values()]);
      await flush();

      const played = instruments.filter((i) => i.triggerAttack.mock.calls.length > 0);
      expect(played, 'one instance per channel').toHaveLength(2);
      for (const channel of [3, 5]) {
        const own = state.instruments.get(key(7, channel)) as (typeof instruments)[number];
        expect(own.triggerAttack).toHaveBeenCalledTimes(1);
        expect(reaches(own.output, strips.get(channel)!.native)).toBe(true);
        expect(reaches(own.output, strips.get(channel === 3 ? 5 : 3)!.native)).toBe(false);
        expect(reaches(own.output, state.synthBus.native)).toBe(false);
      }

      // Words typed in the editor reach both, and make no third chip.
      await engine.updateMAMEChipTextParam(7, 'speechText', 'HEART');
      for (const i of played) expect(i.setTextParam).toHaveBeenCalledWith('speechText', 'HEART');
      expect(instruments).toHaveLength(2);
    });
});

describe('D-50 on tracker channels', () => {
  it('is told the channel before every key and release, for its Separate Channel', async () => {
    const calls: string[] = [];
    const d50 = Object.assign(Object.create(D50Synth.prototype), {
      output: new FakeAudioNode(), dispose: vi.fn(), setChannel: (ch?: number) => calls.push(`channel ${ch}`),
      triggerAttack: () => calls.push('on'), triggerRelease: () => calls.push('off'),
    });
    factory.createInstrument.mockReset();
    factory.createInstrument.mockReturnValue(d50);
    const { engine } = makeEngine();
    const config = { id: 7, name: 'd50', synthType: 'D50', effects: [] } as unknown as InstrumentConfig;
    engine.triggerNoteAttack(7, 'C4', 0, 1, config, undefined, false, false, 3);
    engine.triggerNoteRelease(7, 'C4', 0, config, 3);
    engine.triggerNote(7, 'C4', 0, 0, 1, config, false, false, 1);
    await flush();
    expect(calls).toEqual(['channel 3', 'on', 'channel 3', 'off', 'channel 1', 'on']);
  });
});
