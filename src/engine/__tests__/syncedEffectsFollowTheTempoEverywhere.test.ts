/**
 * An effect with Sync on follows a tempo change wherever it plays. Only master and instrument effects did: an echo
 * aimed at a channel, on a mixer channel, group or send, on a drum pad or in the DJ mixer kept its first tempo.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import type { DrumPad } from '@/types/drumpad';
import type { DJEngine } from '../dj/DJEngine';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { computeSyncedValue } from '../bpmSync';

const live = vi.hoisted(() => ({ engine: null as unknown }));
vi.mock('@/engine/ToneEngine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ToneEngine')>()),
  getToneEngine: () => live.engine,
}));

type Node = import('tone').ToneAudioNode;
type Target = import('@/lib/mixer/mixerRouting').MixerChainTarget;
let Tone: typeof import('tone');
let engine: import('../ToneEngine').ToneEngine;

const echo = (parameters: Record<string, number | string> = { bpmSync: 1, syncDivision: '1/8' }): EffectConfig =>
  ({ id: 'echo', category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 50, parameters: { time: 0.7, feedback: 0.1, ...parameters } }) as EffectConfig;
/** The delay time the real node holds once its ramp is over. */
const time = (node: unknown): number => (node as import('tone').FeedbackDelay).delayTime.getValueAtTime(Tone.now() + 5) as number;
const note = (bpm: number, division: '1/8' | '1/4' = '1/8'): number => computeSyncedValue(bpm, division, 'seconds');

async function insert(target: Target, config: EffectConfig): Promise<Node> {
  const { getChannelEffectsManager } = await import('../ChannelEffectsManager');
  const { chainKey } = await import('@/lib/mixer/mixerRouting');
  await getChannelEffectsManager().addEffect(chainKey(target), config);
  return getChannelEffectsManager().getEffectNodes(config.id)[0] as Node;
}

/** Builds the effect where it plays and gives its node. */
const PLACES: Record<string, (config: EffectConfig) => Promise<unknown>> = {
  'aimed at a channel': async (config) => {
    const { getChannelRoutedEffectsManager } = await import('../tone/ChannelRoutedEffects');
    const { createEffect } = await import('../factories/EffectFactory');
    const node = await createEffect(config);
    const manager = getChannelRoutedEffectsManager(new Tone.Gain()) as unknown as { slots: unknown[] };
    manager.slots = [null, { effectConfigs: [config], effectNodes: [node] }];
    return node;
  },
  'on a mixer channel': (config) => insert({ kind: 'channel', channel: 2 }, config),
  'on a mixer group': (config) => insert({ kind: 'group', id: 1 }, config),
  'on a send': (config) => insert({ kind: 'send', bus: 0 }, config),
  'on a drum pad': async (config) => {
    const { DrumPadEngine } = await import('../drumpad/DrumPadEngine');
    const { setDrumPadInstances } = await import('../drumpad/drumPadInstance');
    const context = Tone.getContext().rawContext;
    const pads = Object.assign(Object.create(DrumPadEngine.prototype), {
      context, masterGain: context.createGain(), outputs: new Map(), padEffects: new Map(),
    });
    setDrumPadInstances(pads, null);
    const off = { ...echo(), id: 'off', enabled: false };
    return (await pads.ensurePadEffectsChain({ id: 1, output: 'stereo', effects: [off, config] } as unknown as DrumPad)).effects[0];
  },
  'in the DJ mixer': async (config) => {
    const { DJMixerEngine } = await import('../dj/DJMixerEngine');
    const { setDJEngineHolder } = await import('../dj/DJPhase');
    const mixer = new DJMixerEngine();
    setDJEngineHolder({ mixer } as unknown as DJEngine);
    await mixer.rebuildMasterEffects([config]);
    return (mixer as unknown as { masterEffectsNodes: Node[] }).masterEffectsNodes[0];
  },
};

/** A tempo change of the song; with no deck playing, the DJ mixer reads it from the store. */
async function setTempo(bpm: number): Promise<void> {
  (await import('@/stores/useTransportStore')).useTransportStore.setState({ bpm });
  engine.setBPM(bpm);
}

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
  const { ToneEngine } = await import('../ToneEngine');
  engine = Object.assign(Object.create(ToneEngine.prototype), { masterEffectConfigs: new Map(), instrumentEffectNodes: new Map() });
  live.engine = engine;
}, 120_000);

beforeEach(async () => {
  (await import('../ChannelEffectsManager')).getChannelEffectsManager().disposeAll();
  await setTempo(120);
});

describe.each(Object.entries(PLACES))('an echo %s', (_place, build) => {
  it('follows a tempo change with Sync on', async () => {
    const node = await build(echo());
    expect(time(node)).toBeCloseTo(note(120), 3);
    await setTempo(100);
    expect(time(node)).toBeCloseTo(note(100), 3);
  }, 60_000);

  it('keeps its own time with Sync off', async () => {
    const node = await build(echo({ bpmSync: 0 }));
    await setTempo(100);
    expect(time(node)).toBeCloseTo(0.7, 3);
  }, 60_000);
});

it('a mixer insert takes the tempo when Sync is turned on, and the new note when it is changed', async () => {
  const { useMixerStore } = await import('@/stores/useMixerStore');
  const target: Target = { kind: 'channel', channel: 2 };
  const config = echo({ bpmSync: 0, syncDivision: '1/8' });
  const node = await insert(target, config);
  useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 2 ? { ...c, insertEffects: [config] } : c)) }) as never);
  useMixerStore.getState().updateChainEffect(target, 0, { parameters: { bpmSync: 1 } });
  expect(time(node)).toBeCloseTo(note(120), 3);
  useMixerStore.getState().updateChainEffect(target, 0, { parameters: { syncDivision: '1/4' } });
  expect(time(node)).toBeCloseTo(note(120, '1/4'), 3);
}, 60_000);
