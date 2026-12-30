/**
 * The dub bus, a channel's dub shape and the vocoder build their effects themselves, not through createEffect, so a
 * load that failed there reached only the console. And an engine that loaded but did not start (its worklet posts
 * { type: 'error' }) told nobody anywhere. Each case starts from fresh modules: a notice is given once per page load.
 */
import { describe, it, expect, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import { loadsHaveEnded } from '@/test/audio/loadsHaveEnded';
import type { EffectConfig } from '@typedefs/instrument';
import type { PadProgram } from '@/lib/xypad/padPrograms';
import type { MasterEffectsContext } from '@engine/tone/MasterEffectsChain';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

/** How many of the next worklet loads fail; Infinity also fails every fetch. */
let failing = 0;
/** Every .wasm file arrives, but does not compile: the load is good and the engine cannot start. */
let brokenWasm = false;
const seen: string[] = [];

/** Loads that are still on their way to failing. */
let falling = 0;
const fail = async (what: string): Promise<never> => {
  falling++;
  await realDelay(2);
  falling--;
  throw new Error(`${what} did not load (test)`);
};
/** Every load has ended and whoever heard of it has spoken. */
const allEnded = async (expected = 0) => {
  // A notice that is due is waited for; the turns after it catch one too many.
  await vi.waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(expected), { timeout: 20000 }).catch(() => {});
  await loadsHaveEnded(() => (falling ? `falling ${performance.now()}` : seen.length));
};

beforeAll(() => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const worklet = (globalThis as unknown as { AudioWorklet: { prototype: { addModule(url: string): Promise<void> } } }).AudioWorklet.prototype;
  const addModule = worklet.addModule;
  worklet.addModule = function (this: unknown, url: string) {
    if (failing > 0) { failing--; return fail(url); }
    return addModule.call(this as typeof worklet, url);
  };
  const realFetch = globalThis.fetch;
  const patched = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (failing === Infinity) return fail(String(input));
    if (brokenWasm && String(input).split('?')[0].endsWith('.wasm')) return Promise.resolve(new Response(new Uint8Array(64)));
    return realFetch(input, init);
  }) as typeof fetch;
  globalThis.fetch = patched;
  window.fetch = patched;
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

let context: OfflineAudioContext;

beforeEach(async () => {
  failing = 0;
  brokenWasm = false;
  vi.resetModules();
  const Tone = await import('tone');
  context = new OfflineAudioContext(2, 4800, 48000);
  Tone.setContext(context as never);
  const { useNotificationStore } = await import('@stores/useNotificationStore');
  seen.length = 0;
  const known = new Set<string>();
  // Notices go away by themselves, so every one is recorded as it is added.
  useNotificationStore.subscribe((state) => {
    for (const n of state.notifications) if (!known.has(n.id)) { known.add(n.id); seen.push(n.message); }
  });
}, 120_000);

// A context that never rendered keeps its worklet threads running; after forty tests they filled every core.
afterEach(async () => { await context.startRendering().catch(() => {}); });

type Host = {
  build: () => Promise<() => void>;
  parts: string[];
  /** Parts whose DSP is JavaScript: a broken .wasm file cannot stop them. */
  noWasm?: string[];
  /** Its worklet refuses to run under Node, so here it reports a failed start after every good load. */
  notInNode?: true;
  /** The bus is made with the Mad Professor plate, which fades out while the chosen plate comes in. */
  outgoing?: string;
};

async function echo(type: 're201' | 'anotherDelay' | 'reTapeEcho' | 'tapeEcho2' | 'tapeDelay'): Promise<() => void> {
  const { createDubEchoEngine } = await import('@engine/dub/DubEchoEngine');
  const { DEFAULT_DUB_BUS } = await import('@typedefs/dub');
  const engine = createDubEchoEngine(type, { ...DEFAULT_DUB_BUS });
  return () => engine.dispose();
}

async function shape(kind: 'ringMod' | 'lofi'): Promise<() => void> {
  const { ChannelShapeStage } = await import('@engine/dub/ChannelShapeStage');
  const duck = context.createGain();
  const stage = new ChannelShapeStage(context, context.createGain(), context.createGain(), duck.gain);
  stage.set(kind);
  await vi.waitFor(() => expect(stage.built).toBe(true), { interval: 1 });
  return () => stage.dispose();
}

async function bus(plateStage: 'madprofessor' | 'dattorro'): Promise<() => void> {
  const { DubBus } = await import('@engine/dub/DubBus');
  const dubBus = new DubBus(context as unknown as AudioContext, context.destination);
  dubBus.setSettings({ plateStage });
  return () => dubBus.dispose();
}

const BUS_PARTS = ['Dub Bus Tone Arm', 'Dub Bus Vinyl', 'Dub Bus Phaser', 'Dub Bus Return Equalizer', 'Dub Bus Ring Modulator', 'Dub Bus Lo-fi', 'Dub Bus Spring Reverb'];
const BUS_NO_WASM = ['Dub Bus Tone Arm', 'Dub Bus Vinyl'];

const HOSTS: Record<string, Host> = {
  'dub bus, Mad Professor plate': { build: () => bus('madprofessor'), parts: [...BUS_PARTS, 'Dub Bus Plate (Mad Professor)'], noWasm: BUS_NO_WASM },
  'dub bus, Dattorro plate': { build: () => bus('dattorro'), parts: [...BUS_PARTS, 'Dub Bus Plate (Dattorro)'], noWasm: BUS_NO_WASM, outgoing: 'Dub Bus Plate (Mad Professor)' },
  'echo RE-201': { build: () => echo('re201'), parts: ['Dub Bus Echo (RE-201)'], notInNode: true },
  'echo Another Delay': { build: () => echo('anotherDelay'), parts: ['Dub Bus Echo (Another Delay)'], notInNode: true },
  'echo RE Tape Echo': { build: () => echo('reTapeEcho'), parts: ['Dub Bus Echo (RE Tape Echo)'] },
  'echo Tape Echo 2': { build: () => echo('tapeEcho2'), parts: ['Dub Bus Echo (Tape Echo 2)'] },
  'echo Tape Echo': { build: () => echo('tapeDelay'), parts: ['Dub Bus Echo (Tape Echo)'], noWasm: ['Dub Bus Echo (Tape Echo)'] },
  'channel Ring Modulator': { build: () => shape('ringMod'), parts: ['Channel Ring Modulator'] },
  'channel Lo-fi': { build: () => shape('lofi'), parts: ['Channel Lo-fi'] },
  'vocoder Auto-Tune': {
    build: async () => {
      const { VocoderEngine } = await import('@engine/vocoder/VocoderEngine');
      const vocoder = new VocoderEngine(context.createGain());
      vocoder.setRealAutoTuneEnabled(true);
      return () => vocoder.setRealAutoTuneEnabled(false);
    },
    parts: ['Vocoder Auto-Tune'],
    noWasm: ['Vocoder Auto-Tune'],
  },
};

const notLoaded = (name: string) => `${name} did not load, so it does not work as it should. Save your song and reload the page to retry.`;
const notStarted = (name: string) => `${name} stopped with an error, so it does not work as it should. Save your song and reload the page to retry.`;

describe.each(Object.entries(HOSTS))('%s', (_label, host) => {
  it('a failed load: one notice per part, also when it is built twice', async () => {
    failing = Infinity;
    await host.build();
    await host.build();
    const due = [...host.parts, ...(host.outgoing ? [host.outgoing] : [])].map(notLoaded).sort();
    await allEnded(due.length);
    expect([...seen].sort()).toEqual(due);
  }, 180_000);

  it('a good load, also on the second try: no notice', async () => {
    failing = 1;
    await host.build();
    await audioLoadsSettled(300, 60000);
    await allEnded(host.notInNode ? host.parts.length : 0);
    expect(failing).toBe(0);
    expect(seen).toEqual(host.notInNode ? host.parts.map(notStarted) : []);
  }, 180_000);

  it('removed while it loaded: no notice', async () => {
    failing = Infinity;
    (await host.build())();
    await allEnded(host.outgoing ? 1 : 0);
    // The outgoing plate is disposed at the end of its fade, not with the bus.
    expect(seen).toEqual(host.outgoing ? [notLoaded(host.outgoing)] : []);
  }, 180_000);

  it('its engine arrives broken: one notice per part', async () => {
    brokenWasm = true;
    await host.build();
    await audioLoadsSettled(300, 60000);
    await context.startRendering();
    const due = host.parts.filter((part) => !host.noWasm?.includes(part)).map(notStarted).sort();
    await allEnded(due.length);
    // Whether the outgoing plate still tells depends on how far its fade is.
    const told = () => seen.filter((m) => !host.outgoing || m !== notStarted(host.outgoing)).sort();
    await vi.waitFor(() => expect(told()).toEqual(due), { timeout: 20000 });
  }, 180_000);
});

describe('a worklet that throws while it runs', () => {
  it('tells once, and not after the part was removed', async () => {
    const { VocoderEngine } = await import('@engine/vocoder/VocoderEngine');
    const vocoder = new VocoderEngine(context.createGain());
    const start = async (): Promise<AudioWorkletNode> => {
      vocoder.setRealAutoTuneEnabled(true);
      await audioLoadsSettled();
      return (vocoder as unknown as { autoTune: { detectorNode: AudioWorkletNode } }).autoTune.detectorNode;
    };
    const removed = await start();
    vocoder.setRealAutoTuneEnabled(false);
    removed.dispatchEvent(new Event('processorerror'));
    expect(seen).toEqual([]);
    const live = await start();
    live.dispatchEvent(new Event('processorerror'));
    live.dispatchEvent(new Event('processorerror'));
    expect(seen).toEqual([notStarted('Vocoder Auto-Tune')]);
  }, 60_000);
});

describe('an effect the user added', () => {
  it('its engine arrives broken: tells once', async () => {
    await import('@engine/registry/effects');
    const { EffectRegistry } = await import('@engine/registry/EffectRegistry');
    const { BUZZ_EFFECT_IDS } = await import('@engine/registry/effects/buzzmachine');
    const { createEffectChain } = await import('../EffectFactory');
    brokenWasm = true;
    const told: string[] = [];
    const silent: string[] = [];
    const wrong: string[] = [];
    /** Their DSP is JavaScript, or (PitchFormant) its engine lies inside its JavaScript file: a broken .wasm file cannot stop them. */
    const javascriptOnly = ['AutoTune', 'PitchFormant', 'ReRebirthCompressor', 'ReRebirthDelay', 'ReRebirthDistortion', 'ReRebirthPatternFilter', 'TapeDelay', 'Tumult'];
    const buzz = new Set<string>(BUZZ_EFFECT_IDS);
    for (const type of EffectRegistry.getAllIds().filter((id) => !buzz.has(id))) {
      const descriptor = await EffectRegistry.ensure(type);
      if (descriptor?.category !== 'wasm') continue;
      seen.length = 0;
      const config = { id: `fx-${type}`, category: 'wasm', type, enabled: true, wet: 100, parameters: { ...descriptor.getDefaultParameters() } } as EffectConfig;
      for (let i = 0; i < 2; i++) await createEffectChain([config]).catch(() => {});
      await audioLoadsSettled(60, 60000);
      await allEnded(javascriptOnly.includes(type) ? 0 : 1);
      if (seen.length === 0) silent.push(type);
      else if (seen.length === 1 && seen[0] === notStarted(descriptor.name)) told.push(type);
      else wrong.push(`${type}: ${JSON.stringify(seen)}`);
    }
    expect(wrong).toEqual([]);
    expect(silent.sort()).toEqual(javascriptOnly);
    expect(told.length).toBeGreaterThan(80);
  }, 400_000);
});

describe('the hosts that use createEffect pass on an effect that could not be made', () => {
  const config = { id: 'fx', category: 'tonejs', type: 'TestBroken', enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;
  const message = 'TestBroken did not load, so it does not work as it should. Remove it and add it again to retry.';

  beforeEach(async () => {
    const { EffectRegistry } = await import('@engine/registry/EffectRegistry');
    EffectRegistry.registerLazy(['TestBroken'], () => Promise.reject(new Error('chunk did not load (test)')));
  });

  it('master', async () => {
    const Tone = await import('tone');
    const { rebuildMasterEffects } = await import('@engine/tone/MasterEffectsChain');
    await rebuildMasterEffects({
      masterEffectsInput: new Tone.Gain(), blepInput: new Tone.Gain(), masterEffectsNodes: [],
      masterEffectConfigs: new Map(), masterEffectAnalysers: new Map(), masterEffectsRebuildVersion: 0, _isPlaying: false,
      _notifyNoiseEffectsPlaying: () => {}, applyEffectParametersDiff: () => {}, updateBpmSyncedEffects: async () => {},
    } as MasterEffectsContext, [config]);
    expect(seen).toEqual([message]);
  }, 180_000);

  it('channel', async () => {
    const { getChannelEffectsManager } = await import('@engine/ChannelEffectsManager');
    await expect(getChannelEffectsManager().addEffect(0, config)).rejects.toThrow();
    expect(seen).toEqual([message]);
  }, 60_000);

  it('DJ', async () => {
    const { DJMixerEngine } = await import('@engine/dj/DJMixerEngine');
    await new DJMixerEngine().rebuildMasterEffects([config]);
    expect(seen).toEqual([message]);
  }, 60_000);

  it('X/Y pad', async () => {
    const { realPadDeps } = await import('@engine/xypad/padNodes');
    const deps = await realPadDeps(() => {});
    await expect(deps.createSlotNode({ id: 'test', effectType: 'TestBroken' } as PadProgram, context.createGain())).rejects.toThrow();
    expect(seen).toEqual([message]);
  }, 60_000);
});
