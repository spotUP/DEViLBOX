/**
 * Turning Sync off puts an effect back on the time its knob shows, at once, wherever it plays. An effect in the DJ
 * mixer follows its knobs while it sounds, and its synced time is that of the deck that is heard.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import type { DrumPad } from '@/types/drumpad';
import type { DJEngine } from '../dj/DJEngine';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { computeSyncedValue } from '../bpmSync';

type Node = import('tone').FeedbackDelay;
interface Playing { node: () => Node; set: (config: EffectConfig) => unknown }
let Tone: typeof import('tone');
let engine: import('../ToneEngine').ToneEngine;
let maps: Record<'masterEffectConfigs' | 'instrumentEffectNodes' | 'instrumentEffectChains', Map<unknown, unknown>>;
let mixer: import('../dj/DJMixerEngine').DJMixerEngine | null = null;

const KNOB = 0.7;
const echo = (parameters: Record<string, number | string> = {}, wet = 50): EffectConfig => ({
  id: 'echo', category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet,
  parameters: { time: KNOB, feedback: 0.1, bpmSync: 1, syncDivision: '1/8', ...parameters },
}) as EffectConfig;
/** The delay time the real node holds once its ramp is over. */
const time = (node: Node): number => node.delayTime.getValueAtTime(Tone.now() + 5) as number;
const eighth = (bpm: number): number => computeSyncedValue(bpm, '1/8', 'seconds');

async function create(config: EffectConfig): Promise<Node> {
  return (await (await import('../factories/EffectFactory')).createEffect(config)) as unknown as Node;
}

async function startDjMixer(config: EffectConfig): Promise<Node> {
  const { DJMixerEngine } = await import('../dj/DJMixerEngine');
  const { setDJEngineHolder } = await import('../dj/DJPhase');
  mixer = new DJMixerEngine();
  setDJEngineHolder({ mixer } as unknown as DJEngine);
  await mixer.rebuildMasterEffects([config]);
  return (mixer as unknown as { masterEffectsNodes: Node[] }).masterEffectsNodes[0];
}

/** Two decks: A at 100 BPM, B at 150 BPM. */
async function decks(playing: { A?: boolean; B?: boolean }, crossfaderPosition: number): Promise<void> {
  const { useDJStore } = await import('@/stores/useDJStore');
  const { A, B, C } = useDJStore.getState().decks;
  useDJStore.setState({
    crossfaderPosition,
    decks: {
      A: { ...A, isPlaying: !!playing.A, effectiveBPM: 100, volume: 1 },
      B: { ...B, isPlaying: !!playing.B, effectiveBPM: 150, volume: 1 },
      C: { ...C, isPlaying: false },
    },
  });
}

/** Builds the effect where it plays; `set` is the call a knob or the Sync button of that place makes. */
const PLACES: Record<string, (config: EffectConfig) => Promise<Playing>> = {
  'on the master': async (config) => {
    const node = await create(config);
    maps.masterEffectConfigs.set('echo', { node, config });
    return { node: () => node, set: (next) => engine.updateMasterEffectParams('echo', next) };
  },
  'on an instrument': async (config) => {
    const node = await create(config);
    maps.instrumentEffectNodes.set('1:echo', { node, config });
    return { node: () => node, set: (next) => engine.updateInstrumentEffectParams('echo', next) };
  },
  'aimed at a channel': async (config) => {
    const { getChannelRoutedEffectsManager } = await import('../tone/ChannelRoutedEffects');
    const node = await create(config);
    const manager = getChannelRoutedEffectsManager(new Tone.Gain()) as unknown as { slots: unknown[] };
    manager.slots = [null, { effectConfigs: [config], effectNodes: [node] }];
    return { node: () => node, set: (next) => engine.updateMasterEffectParams('echo', next) };
  },
  'on a mixer channel': async (config) => {
    const { getChannelEffectsManager } = await import('../ChannelEffectsManager');
    const { chainKey } = await import('@/lib/mixer/mixerRouting');
    const key = chainKey({ kind: 'channel', channel: 2 });
    await getChannelEffectsManager().addEffect(key, config);
    const node = getChannelEffectsManager().getEffectNodes('echo')[0] as unknown as Node;
    return { node: () => node, set: (next) => getChannelEffectsManager().updateEffectParams(key, 0, next) };
  },
  'on a drum pad': async (config) => {
    const { DrumPadEngine } = await import('../drumpad/DrumPadEngine');
    const context = Tone.getContext().rawContext;
    const pads = Object.assign(Object.create(DrumPadEngine.prototype), {
      context, masterGain: context.createGain(), outputs: new Map(), padEffects: new Map(), pendingCleanupTimers: new Set(),
    }) as import('../drumpad/DrumPadEngine').DrumPadEngine;
    (await import('../drumpad/drumPadInstance')).setDrumPadInstances(pads, null); // the live one, as the tempo update finds it
    const set = (next: EffectConfig) => pads.updatePadEffects([{ id: 1, output: 'stereo', effects: [next] } as unknown as DrumPad]);
    await set(config);
    return { node: () => (pads as unknown as { padEffects: Map<number, { effects: Node[] }> }).padEffects.get(1)!.effects[0], set };
  },
  'in the DJ mixer': async (config) => {
    const node = await startDjMixer(config);
    return { node: () => node, set: (next) => engine.updateMasterEffectParams('echo', next) };
  },
};

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
  const { ToneEngine } = await import('../ToneEngine');
  maps = { masterEffectConfigs: new Map(), instrumentEffectNodes: new Map(), instrumentEffectChains: new Map() };
  engine = Object.assign(Object.create(ToneEngine.prototype), maps);
  // Not vi.mock: the instrument store and ToneEngine import each other, so the store would get the real
  // getToneEngine, build a second engine and lose the audio context of this test.
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(engine);
}, 120_000);

beforeEach(async () => {
  Object.values(maps).forEach((map) => map.clear());
  (await import('../ChannelEffectsManager')).getChannelEffectsManager().disposeAll();
  const { useAudioStore } = await import('@/stores/useAudioStore');
  useAudioStore.setState({ masterEffects: [], masterEffectsBypassed: false });
  (await import('@/stores/useTransportStore')).useTransportStore.setState({ bpm: 120, beatTicks: 24 });
  Tone.getTransport().bpm.value = 120;
  await decks({}, 0.5);
});

afterEach(async () => {
  (await import('../dj/DJPhase')).setDJEngineHolder(null);
  (await import('../drumpad/drumPadInstance')).setDrumPadInstances(null, null);
  mixer?.dispose();
  mixer = null;
  const { getChannelRoutedEffectsManager } = await import('../tone/ChannelRoutedEffects');
  const manager = getChannelRoutedEffectsManager() as unknown as { slots: unknown[] } | null;
  if (manager) manager.slots = [];
});

describe.each(Object.entries(PLACES))('an echo %s', (_place, build) => {
  it('goes back to the time its knob shows when Sync is turned off, and takes the tempo when it is turned on', async () => {
    const { node, set } = await build(echo());
    expect(time(node())).toBeCloseTo(eighth(120), 3);
    await set(echo({ bpmSync: 0 }));
    expect(time(node())).toBeCloseTo(KNOB, 3);
    await set(echo({ bpmSync: 1 }));
    await engine.updateBpmSyncedEffects(120); // what the stores do after Sync goes on
    expect(time(node())).toBeCloseTo(eighth(120), 3);
  }, 60_000);

  it('follows the tempo down and back up again', async () => {
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const { node } = await build(echo());
    for (const bpm of [125, 90, 125]) {
      useTransportStore.getState().setBPM(bpm);
      engine.setBPM(bpm);
      expect(time(node())).toBeCloseTo(eighth(bpm), 3);
    }
  }, 60_000);
});

it('an echo whose time was never set goes back to the default time', async () => {
  const { time: _unset, ...rest } = echo().parameters;
  const { node, set } = await PLACES['on a mixer channel']({ ...echo(), parameters: rest });
  await set({ ...echo(), parameters: { ...rest, bpmSync: 0 } });
  expect(time(node())).toBeCloseTo(0.25, 3);
}, 60_000);

it('an instrument echo takes the tempo in the moment its Sync is turned on', async () => {
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const config = echo({ bpmSync: 0 });
  const { node } = await PLACES['on an instrument'](config);
  maps.instrumentEffectChains.set(1, { effects: [node()] });
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Echo', effects: [config] }] } as never);
  useInstrumentStore.getState().updateEffect(1, 'echo', { parameters: { bpmSync: 1 } });
  await new Promise((done) => setTimeout(done, 100));
  expect(time(node())).toBeCloseTo(eighth(120), 3);
}, 60_000);

describe('an effect in the DJ mixer', () => {
  it('follows its time, note and amount knobs while it plays', async () => {
    const node = await startDjMixer(echo({ bpmSync: 0 }));
    engine.updateMasterEffectParams('echo', echo({ bpmSync: 0, time: 0.3 }, 20));
    expect(time(node)).toBeCloseTo(0.3, 3);
    expect(node.wet.getValueAtTime(Tone.now() + 5)).toBeCloseTo(0.2, 3);
    engine.updateMasterEffectParams('echo', echo({ syncDivision: '1/4' }));
    expect(time(node)).toBeCloseTo(eighth(120) * 2, 3);
  }, 60_000);

  it('has the setting that was changed while it was loading', async () => {
    const { useAudioStore } = await import('@/stores/useAudioStore');
    useAudioStore.setState({ masterEffects: [echo({ bpmSync: 0, time: 0.3 })] });
    expect(time(await startDjMixer(echo({ bpmSync: 0 })))).toBeCloseTo(0.3, 3);
  }, 60_000);

  it('starts at the tempo of the playing deck and not of the tracker', async () => {
    await decks({ A: true }, 0);
    expect(time(await startDjMixer(echo()))).toBeCloseTo(eighth(100), 3);
  }, 60_000);

  it('follows the deck that is louder through the crossfader, and the tracker when the decks stop', async () => {
    await decks({ A: true, B: true }, 0.1);
    const node = await startDjMixer(echo());
    expect(time(node)).toBeCloseTo(eighth(100), 3);
    await decks({ A: true, B: true }, 0.9);
    expect(time(node)).toBeCloseTo(eighth(150), 3);
    engine.setBPM(90); // the tracker's tempo does not reach it while a deck plays
    expect(time(node)).toBeCloseTo(eighth(150), 3);
    await decks({}, 0.9);
    expect(time(node)).toBeCloseTo(eighth(120), 3);
  }, 60_000);
});

describe('a song that alternates rows of 12 and 7 ticks, so its beats last 0.380 s', () => {
  /** Rows told a few milliseconds early or late. Returns the tempo updates the effects got. */
  async function play(second: number): Promise<number> {
    const [{ songRow }, { useTransportStore }] = await Promise.all([import('../songClock'), import('@/stores/useTransportStore')]);
    useTransportStore.setState({ bpm: 125, speed: 12, beatTicks: 24 });
    Tone.getTransport().bpm.value = 125;
    let updates = 0, time = 50;
    // what usePatternPlayback does
    const off = useTransportStore.subscribe((s, before) => { if (s.beatTicks !== before.beatTicks) { updates++; void engine.updateBpmSyncedEffects(s.bpm); } });
    songRow(5, 1); // somewhere else: this Play is a jump
    for (let i = 0; i < 130; i++) { songRow(i % 64, time + Math.sin(i * 7) * 0.004); time += i % 2 ? second : 0.24; }
    off();
    return updates;
  }

  it.each(Object.entries(PLACES).filter(([place]) => place !== 'in the DJ mixer'))('an echo %s repeats on those beats', async (_place, build) => {
    const { node } = await build(echo());
    expect(await play(0.14)).toBe(1); // once, not row by row
    expect(time(node())).toBeCloseTo(0.19, 6);
    expect(time(await create(echo()))).toBeCloseTo(0.19, 6); // one added while the song plays
  });

  it('even rows leave the echo alone', async () => {
    const { node } = await PLACES['on the master'](echo());
    expect(await play(0.24)).toBe(0);
    expect(time(node())).toBeCloseTo(eighth(120), 6); // no update came, not even one with the new tempo
  });
});
