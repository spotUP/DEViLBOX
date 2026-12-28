/**
 * Play waited for ever on a synth that never answered, so the whole song was silent (row SHARE-303-SILENT). Now the
 * wait ends after SYNTH_START_LIMIT_MS, the person is told the instrument, and the synth joins at its next note once
 * it answers: the notes in between are left out, not kept to sound all at once.
 *
 * Real ToneEngine code; only the audio plumbing around it is replaced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { FakeGain, factory } = vi.hoisted(() => {
  class Param { value: number; constructor(v: number) { this.value = v; } cancelScheduledValues() { /* fake */ } }
  class FakeGain {
    gain: Param;
    numberOfOutputs = 1;
    constructor(v = 1) { this.gain = new Param(v); }
    connect(n: unknown) { return n; }
    disconnect() { /* fake */ }
    dispose() { /* fake */ }
  }
  return { FakeGain, factory: { createInstrument: vi.fn(), createEffect: vi.fn() } };
});

vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), Gain: FakeGain }));
vi.mock('@/engine/InstrumentFactory', () => ({ InstrumentFactory: factory }));
vi.mock('@/engine/InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));

import { ToneEngine } from '../ToneEngine';
import { SynthRegistry } from '../registry/SynthRegistry';
import { SYNTH_START_LIMIT_MS } from '../tone/lateSynths';
import { useNotificationStore } from '@stores/useNotificationStore';

const CHANNEL = 2;

/** A synth like the shipped ones: a key that comes before it is ready waits for it (afterVoiceSetup). */
class SlowSynth {
  readonly name = 'slow';
  output = new FakeGain();
  heard: string[] = [];
  bends: number[] = [];
  disposed = false;
  ready!: () => void;
  fail!: (err: Error) => void;
  private readonly start = new Promise<void>((resolve, reject) => { this.ready = resolve; this.fail = reject; });
  constructor() { this.start.catch(() => {}); }
  ensureInitialized = (): Promise<void> => this.start;
  triggerAttack(note: string): void { void this.start.then(() => this.heard.push(`on ${note}`), () => {}); }
  triggerRelease(): void { void this.start.then(() => this.heard.push('off'), () => {}); }
  triggerAttackRelease(note: string): void { this.triggerAttack(note); }
  setFrequency(hz: number): void { this.bends.push(hz); }
  releaseAll(): void { /* fake */ }
  dispose(): void { this.disposed = true; }
}

const built = new Map<number, SlowSynth[]>();
const last = (id: number): SlowSynth => built.get(id)!.at(-1)!;
const config = (id: number, name: string, synthType = 'TB303') => ({ id, name, synthType, effects: [] } as unknown as InstrumentConfig);
const usage = (...ids: number[]) => new Map(ids.map((id) => [id, new Set([CHANNEL])]));
const messages = (): string[] => useNotificationStore.getState().notifications.map((n) => n.message);
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

function makeEngine(state = 'running') {
  const engine = Object.assign(Object.create(ToneEngine.prototype), {
    instruments: new Map(), instrumentSynthTypes: new Map(), instrumentEffectChains: new Map(), instrumentEffectNodes: new Map(),
    instrumentAnalysers: new Map(), instrumentOutputOverrides: new Map(), instrumentLoadingPromises: new Map(), retryingAttack: new Map(),
    pendingEffectChains: new Map(), releaseRestores: new Map(), channelSynthLanes: new Map(), activeVoices: new Map(),
    channelLastNote: new Map(), channelMaxVoices: new Map(), channelPitchState: new Map(), releaseRestoreTimeouts: new Map(),
    preloadGeneration: 0, masterInput: new FakeGain(), synthBus: new FakeGain(), _nativeContext: undefined as unknown,
    getChannelOutput: () => new FakeGain(), getSafeTime: (t?: number) => t ?? 0,
    keepChannelKey: () => {}, createVoice: () => ({}), stopVoice: () => {}, buildInstrumentEffectChain: async () => {}, routeNativeEngineOutput: () => {},
  }) as unknown as ToneEngine;
  // getInstrument compares this with Tone's context only when there is one
  if (state !== 'running') Object.defineProperty(engine, '_nativeContext', { get: () => (new Error().stack!.includes('getInstrument') ? undefined : { state }) });
  return engine;
}
const songNote = (engine: ToneEngine, c: InstrumentConfig, note: string): void => {
  engine.triggerNote(c.id, note, 0.1, 1, 1, c, false, false, CHANNEL);
};

beforeEach(() => {
  vi.useFakeTimers();
  built.clear();
  useNotificationStore.getState().clearAll();
  factory.createInstrument.mockReset();
  factory.createInstrument.mockImplementation((c: InstrumentConfig) => {
    const synth = new SlowSynth();
    built.set(c.id, [...(built.get(c.id) ?? []), synth]);
    return synth;
  });
});
afterEach(() => { vi.useRealTimers(); });

describe('Play and a synth that does not answer', () => {
  const acid = config(1, 'Acid Line'), bass = config(2, 'Deep Bass');

  /** Play with a ready bass and an acid line that has not answered at the limit. */
  async function startWithoutAcid(): Promise<ToneEngine> {
    const engine = makeEngine();
    let started = false;
    const play = engine.ensureWASMSynthsReady([acid, bass], usage(1, 2)).then(() => { started = true; });
    await settle();
    last(2).ready();
    await vi.advanceTimersByTimeAsync(SYNTH_START_LIMIT_MS - 1);
    expect(started, 'a slow synth gets its full time').toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await play;
    return engine;
  }

  it('the song starts at the limit, and the message names that instrument only', async () => {
    await startWithoutAcid();
    expect(messages()).toEqual(['Acid Line is still loading. The song plays without it until it is ready.']);
  });

  it('it joins at its next note; the notes before that are not kept', async () => {
    const engine = await startWithoutAcid();
    for (const note of ['C3', 'D3', 'E3']) {
      songNote(engine, acid, note);
      engine.applySynthFrequency(1, 200, CHANNEL);
      engine.triggerNoteRelease(1, note, 1, acid, CHANNEL);
      songNote(engine, bass, note);
    }
    last(1).ready();
    await settle();
    expect(last(1).heard).toEqual([]);
    expect(last(1).bends).toEqual([]);
    expect(last(2).heard.filter((h) => h !== 'off')).toEqual(['on C3', 'on D3', 'on E3']);

    songNote(engine, acid, 'F3');
    await settle();
    expect(last(1).heard).toContain('on F3');
    expect(built.get(1), 'the same synth, not a new one').toHaveLength(1);
    expect(messages()).toHaveLength(1);
  });

  it('a key of the hand still waits for the synth', async () => {
    const engine = await startWithoutAcid();
    engine.triggerNoteAttack(1, 'C3', 1, 1, acid);
    last(1).ready();
    await settle();
    expect(last(1).heard).toEqual(['on C3']);
  });

  it('Play again while it loads starts at once and says nothing new', async () => {
    const engine = await startWithoutAcid();
    let started = false;
    void engine.ensureWASMSynthsReady([acid, bass], usage(1, 2)).then(() => { started = true; });
    await settle();
    expect(started).toBe(true);
    expect(messages()).toHaveLength(1);
  });

  it('one that fails after the start is reported, and the next Play builds a new one', async () => {
    const engine = await startWithoutAcid();
    last(1).fail(new Error('no worklet'));
    await settle();
    expect(messages().filter((m) => m.startsWith('Could not start Acid Line'))).toHaveLength(1);

    const play = engine.ensureWASMSynthsReady([acid, bass], usage(1, 2));
    await settle();
    expect(built.get(1)).toHaveLength(2);
    expect(built.get(1)![0].disposed).toBe(true);
    last(1).ready();
    await play;
    songNote(engine, acid, 'G3');
    await settle();
    expect(last(1).heard).toContain('on G3');
  });

  it('one that fails after its song has gone is not reported', async () => {
    const engine = await startWithoutAcid();
    const old = last(1);
    engine.disposeInstrument(1);
    old.fail(new Error('disposed during init'));
    await settle();
    expect(messages()).toHaveLength(1); // the one that said it is late
  });

  it('synths that are ready add no wait', async () => {
    const engine = makeEngine();
    factory.createInstrument.mockImplementation((c: InstrumentConfig) => {
      const synth = new SlowSynth();
      synth.ready();
      built.set(c.id, [synth]);
      return synth;
    });
    let started = false;
    void engine.ensureWASMSynthsReady([acid, bass], usage(1, 2)).then(() => { started = true; });
    await settle(); // no time passes
    expect(started).toBe(true);
    expect(vi.getTimerCount(), 'no timer is left behind').toBe(0);
    expect(messages()).toEqual([]);
  });
});

describe('loading a song with a synth that does not answer', () => {
  it('ends, so a shared song still gets its Play prompt', async () => {
    let loaded = false;
    void makeEngine().preloadInstruments([config(1, 'Acid Line')], usage(1)).then(() => { loaded = true; });
    await vi.advanceTimersByTimeAsync(SYNTH_START_LIMIT_MS);
    expect(loaded).toBe(true);
  });

  it('before the first click it says nothing: some synths cannot start without audio, and Play waits for them again', async () => {
    const engine = makeEngine('suspended');
    const load = engine.preloadInstruments([config(1, 'Acid Line')], usage(1));
    await vi.advanceTimersByTimeAsync(SYNTH_START_LIMIT_MS);
    await load;
    expect(messages()).toEqual([]);
    let started = false;
    const play = engine.ensureWASMSynthsReady([config(1, 'Acid Line')], usage(1)).then(() => { started = true; });
    await vi.advanceTimersByTimeAsync(500);
    expect(started).toBe(false);
    last(1).ready();
    await play;
  });

  it('an effect chain that never gets built does not hold it either', async () => {
    const engine = makeEngine();
    (engine as unknown as { buildInstrumentEffectChain: () => Promise<void> }).buildInstrumentEffectChain = () => new Promise<void>(() => {});
    let loaded = false;
    void engine.preloadInstruments([config(1, 'Acid Line')], usage(1)).then(() => { loaded = true; });
    await settle();
    last(1).ready();
    await vi.advanceTimersByTimeAsync(SYNTH_START_LIMIT_MS);
    expect(loaded).toBe(true);
    expect(messages()).toEqual(['Acid Line is still loading. The song plays without it until it is ready.']);
  });
});

describe('a synth type whose code is still loading', () => {
  it('holds Play no longer than the limit, plays no stand-in, and joins when it is here', async () => {
    let arrive!: () => void;
    SynthRegistry.registerLazy(['LateType'], () => new Promise<void>((resolve) => {
      arrive = () => { SynthRegistry.register({ id: 'LateType' } as never); resolve(); };
    }));
    const engine = makeEngine(), c = config(5, 'Far Away', 'LateType');
    const play = engine.ensureWASMSynthsReady([c], usage(5));
    await vi.advanceTimersByTimeAsync(SYNTH_START_LIMIT_MS);
    await play;
    expect(messages()).toEqual(['Far Away is still loading. The song plays without it until it is ready.']);
    songNote(engine, c, 'C3');
    expect(built.has(5), 'nothing to build it from yet').toBe(false);

    arrive();
    await settle();
    songNote(engine, c, 'D3'); // built, not ready
    last(5).ready();
    await settle();
    expect(last(5).heard).toEqual([]);
    songNote(engine, c, 'E3');
    await settle();
    expect(last(5).heard).toContain('on E3');
  });

  it('a failed load is reported and tried again at the next Play', async () => {
    let tries = 0;
    SynthRegistry.registerLazy(['BrokenOnce'], async () => {
      if (tries++ === 0) throw new Error('network');
      SynthRegistry.register({ id: 'BrokenOnce' } as never);
    });
    const engine = makeEngine(), c = config(6, 'Flaky', 'BrokenOnce');
    await engine.ensureWASMSynthsReady([c], usage(6));
    expect(messages()).toEqual(['Could not start Flaky: no sound from it. Press Play to try again.']);
    const play = engine.ensureWASMSynthsReady([c], usage(6));
    await settle();
    expect(built.get(6)).toHaveLength(1);
    last(6).ready();
    await play;
  });
});
