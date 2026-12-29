/**
 * TAB-MEMORY-GROWS: opening songs in turn must not add worklet nodes. The real ToneEngine loads four songs of
 * different synths and effects; every AudioWorkletNode made is counted at its constructor and leaves the count
 * when it is told to end. One pass lets each song finish loading, one replaces it while its effects still load.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from './offlineEngineRender';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VoiceState } from '@engine/tone/ChannelRouting';

const live = new Map<object, string>();
/** Kept once per page on purpose: the silence detector of slotSleep.ts, the two nodes of the worklet profiler and the pitch shifter of the synth bus. */
const ONCE_PER_PAGE = ['dbx-worklet-profiler', 'dbx-worklet-profiler', 'signal-presence', 'signalsmith-stretch'];

function countWorklets(): void {
  const g = globalThis as unknown as Record<string, unknown> & { window: Record<string, unknown> };
  const Real = g.AudioWorkletNode as typeof AudioWorkletNode;
  class Counted extends Real {
    constructor(ctx: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
      super(ctx, name, options);
      live.set(this, name);
      const { port } = this;
      const post = port.postMessage.bind(port);
      port.postMessage = (m: unknown) => {
        if ((m as { type?: string })?.type === 'dispose') live.delete(this);
        post(m);
      };
    }
  }
  g.AudioWorkletNode = Counted;
  g.window.AudioWorkletNode = Counted;
}

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('opening songs in turn', () => {
  it('leaves no worklet, effect chain or voice of a replaced song', async () => {
    vi.resetModules();
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    countWorklets();
    const { getInitialConfig } = await import('@stores/instrument/presetOps');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const engine = getToneEngine();
    vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
    const inside = engine as unknown as { instrumentEffectChains: Map<number, unknown>; instrumentEffectNodes: Map<string, unknown>; activeVoices: Map<number, VoiceState[]>; synthBusPitchShift: { stretchNode: object | null } };

    const song = (firstId: number, parts: [string, string][]) => parts.map(([synthType, effect], i) => ({
      ...getInitialConfig(synthType), id: firstId + i, name: synthType,
      effects: [{ id: `fx${firstId + i}`, type: effect, category: 'wasm', enabled: true, wet: 50, parameters: {} }],
    }) as InstrumentConfig);
    const songs = [
      song(1, [['TB303', 'SpaceEcho'], ['Synth', 'MVerb']]),
      song(3, [['MonoSynth', 'RETapeEcho'], ['FMSynth', 'Saturator']]),
      song(5, [['TB303', 'MVerb'], ['PolySynth', 'EQ8']]),
      song(7, [['WobbleBass', 'SpringReverb'], ['TB303', 'Saturator']]),
    ];

    const open = async (instruments: InstrumentConfig[], finish: boolean) => {
      useInstrumentStore.setState({ instruments });
      const loading = engine.preloadInstruments(instruments).catch(() => undefined);
      if (finish) { await loading; await audioLoadsSettled(); } else await realDelay(0);
      instruments.forEach((cfg, ch) => engine.triggerNote(cfg.id, 'C3', 1, 0, 1, cfg, false, false, ch));
    };
    const voices: VoiceState[] = [];
    let peak = 0;
    for (const finish of [true, false]) {
      for (const instruments of songs) {
        await open(instruments, finish);
        peak = Math.max(peak, live.size);
        voices.push(...[...inside.activeVoices.values()].flat());
        engine.disposeAllInstruments(); // as applySong does for the next song
        await realDelay(finish ? 200 : 0);
      }
    }
    await audioLoadsSettled();
    await realDelay(500);
    expect(peak, 'the songs do make worklets').toBeGreaterThan(ONCE_PER_PAGE.length);
    expect([...live.values()].sort()).toEqual(ONCE_PER_PAGE);
    expect(live.get(inside.synthBusPitchShift.stretchNode!), 'the stretcher left is the one of the synth bus').toBe('signalsmith-stretch');

    // A channel lane's pitch shifter ends with its lane, loaded or still loading.
    const { DeckKeyLock } = await import('@engine/dj/DeckKeyLock');
    const loaded = new DeckKeyLock();
    await vi.waitFor(() => expect(loaded.ready).toBe(true), 10_000);
    expect([...live.values()].filter((n) => n === 'signalsmith-stretch').length).toBe(2);
    loaded.dispose();
    new DeckKeyLock().dispose();
    await audioLoadsSettled();
    await realDelay(500);
    expect([...live.values()].sort()).toEqual(ONCE_PER_PAGE);

    expect(inside.instrumentEffectChains.size).toBe(0);
    expect(inside.instrumentEffectNodes.size).toBe(0);
    expect(voices.length).toBeGreaterThan(0);
    expect(voices.filter((v) => !v.nodes.gain.disposed).length, 'voices of replaced songs still in the graph').toBe(0);
  }, 120_000);
});
