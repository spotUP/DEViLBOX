/**
 * A song of per-channel native synths (one engine per channel it plays on) must not grow engines when it
 * plays, and loading/generating again must dispose the old ones. Cause fixed here: play() (TrackerReplayer ->
 * ensureWASMSynthsReady, called without channel usage) built a second, shared engine per instrument next to
 * the preloaded per-channel ones - an engine nobody plays, still rendering on the audio thread.
 *
 * Real ToneEngine code: preloadInstruments -> getInstrument key selection -> InstrumentFactory (faked),
 * ensureWASMSynthsReady, disposeInstrument. Only the audio plumbing is replaced.
 */
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const { FakeGain, factory } = vi.hoisted(() => {
  class Param { value: number; constructor(v: number) { this.value = v; } cancelScheduledValues() { /* fake */ } }
  class FakeGain {
    gain: Param;
    connections: unknown[] = [];
    constructor(v = 1) { this.gain = new Param(v); }
    connect(n: unknown) { this.connections.push(n); return n; }
    disconnect() { this.connections = []; }
    dispose() { /* fake */ }
  }
  return { FakeGain, factory: { createInstrument: vi.fn(), createEffect: vi.fn() } };
});

vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), Gain: FakeGain }));
vi.mock('@/engine/InstrumentFactory', () => ({ InstrumentFactory: factory }));
vi.mock('@/engine/InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));

import { ToneEngine } from '../ToneEngine';

type FakeSynth = { output: InstanceType<typeof FakeGain>; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; ensureInitialized: () => Promise<void> };

function makeEngine() {
  const state = {
    instruments: new Map(), instrumentSynthTypes: new Map(), instrumentEffectChains: new Map(), instrumentEffectNodes: new Map(),
    instrumentAnalysers: new Map(), instrumentOutputOverrides: new Map(), instrumentLoadingPromises: new Map(),
    pendingEffectChains: new Map(), releaseRestores: new Map(), channelSynthLanes: new Map(), activeVoices: new Map(),
    preloadGeneration: 0, masterInput: new FakeGain(), synthBus: new FakeGain(), _nativeContext: undefined,
    getChannelOutput: () => new FakeGain(),
  };
  return Object.assign(Object.create(ToneEngine.prototype), state) as ToneEngine;
}

// TB303 is a per-channel native type that ensureWASMSynthsReady also readies (Fm1Dub is not in its list)
const acid = (id: number): InstrumentConfig =>
  ({ id, name: `acid ${id}`, synthType: 'TB303', effects: [] } as unknown as InstrumentConfig);

describe('a per-channel synth song keeps one engine per used channel across play and regenerate', () => {
  it('play adds no engine; a second generate disposes every old engine and keeps the count', async () => {
    const built: FakeSynth[] = [];
    factory.createInstrument.mockReset();
    factory.createInstrument.mockImplementation(() => {
      const s: FakeSynth = { output: new FakeGain(), connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn(), ensureInitialized: async () => undefined };
      built.push(s);
      return s;
    });
    const engine = makeEngine();
    // instrument 1 on channel 0, instrument 2 on channels 1..3 (one instrument shared by several lanes)
    const configs = [acid(1), acid(2)];
    const usage = new Map([[1, new Set([0])], [2, new Set([1, 2, 3])]]);
    const live = () => [1, 2].flatMap((id) => engine.instancesOf(id));

    // Generate: applySong preloads with the song's channel usage
    await engine.preloadInstruments(configs, usage);
    expect(built).toHaveLength(4);
    // Play: the replayer's readiness check - with or without usage - builds nothing more
    await engine.ensureWASMSynthsReady(configs);
    await engine.ensureWASMSynthsReady(configs, usage);
    expect(built).toHaveLength(4);
    expect(live()).toHaveLength(4);

    // Generate again: the old engines are disposed, the new song has the same count
    const first = [...built];
    await engine.preloadInstruments(configs, usage);
    await engine.ensureWASMSynthsReady(configs);
    for (const s of first) expect(s.dispose).toHaveBeenCalledTimes(1);
    expect(built).toHaveLength(8);
    expect(live()).toHaveLength(4);
    expect(live().every((s) => !first.includes(s as unknown as FakeSynth))).toBe(true);
  });
});
