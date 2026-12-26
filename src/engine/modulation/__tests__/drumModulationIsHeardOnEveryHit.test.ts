/**
 * "i assigned an lfo now and i hammer the drums but they sound the same": the drum synths that take a whole settings
 * block got a macro or modulator value by a name or in a unit they do not know, and dropped it. Every knob they offer as
 * a target must change the next hit. Rendered offline, no sound device.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

type Values = Array<[string, number]>;
interface Drum {
  output?: AudioNode;
  connect(destination: unknown): void;
  triggerAttack(note: string, time: number, velocity: number): void;
}

let Tone: typeof import('tone');
let setContext: (context: BaseAudioContext) => void;
let send: (instance: object, stored: InstrumentConfig, values: Values) => void;
let createInstrument: (config: InstrumentConfig) => unknown;
let targetsOf: (config: InstrumentConfig) => string[];
let configs: Record<string, InstrumentConfig>;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  const audio = await import('@/utils/audio-context');
  setContext = (context) => audio.setDevilboxAudioContext(context as AudioContext);
  await import('@/stores/useInstrumentStore');
  const player = (await import('@/engine/AutomationPlayer')).getAutomationPlayer();
  send = (instance, stored, values) => player.sendModulation(instance, stored, values);
  const { modulationTargets } = await import('@/hooks/useInstrumentModulators');
  targetsOf = (config) => modulationTargets(config).map((t) => t.parameter);
  const { InstrumentFactory } = await import('@/engine/InstrumentFactory');
  createInstrument = (config) => InstrumentFactory.createInstrument(config);
  const { DEFAULT_SYNARE, DEFAULT_DRUM_MACHINE } = await import('@/types/instrument');
  const make = (synthType: string, sound: object) =>
    ({ id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: -6, pan: 0, ...sound }) as unknown as InstrumentConfig;
  const machine = (drumType: string) => make('DrumMachine', { drumMachine: { ...DEFAULT_DRUM_MACHINE, drumType, noteMode: 'pitch' } });
  configs = {
    Synare: make('Synare', { synare: {
      ...DEFAULT_SYNARE, oscillator2: { enabled: true, detune: 0, mix: 0.5 }, noise: { ...DEFAULT_SYNARE.noise, enabled: true, mix: 0.2 },
      sweep: { ...DEFAULT_SYNARE.sweep, enabled: true },
    } }),
    kick: machine('kick'), snare: machine('snare'), hihat: machine('hihat'),
    TR808: make('TR808', { parameters: { kick_level: 80, kick_tone: 50, kick_decay: 50 } }),
    TR909: make('TR909', { tr909: { kick: { level: 80, tune: 50, decay: 50, attack: 50 } } }),
  };
}, 300000);

/** One second with hits at the given times; `steps` are sums sent on the way, as the 20 ms tick does. */
async function render(config: InstrumentConfig, steps: Array<[at: number, values: Values]>, hits = [0.3], note = 'C2'): Promise<Float32Array> {
  const raw = new OfflineAudioContext(1, 48000, 48000);
  const context = new Tone.OfflineContext(raw as unknown as ConstructorParameters<typeof Tone.OfflineContext>[0]);
  const outer = Tone.getContext();
  let seed = 1;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  Tone.setContext(context);
  setContext(raw);
  try {
    const drum = createInstrument(config) as Drum;
    if (drum.output) Tone.connect(drum.output, Tone.getDestination());
    else drum.connect(Tone.getDestination());
    for (const [at, values] of steps) {
      if (at === 0) send(drum, config, values);
      else context.setTimeout(() => send(drum, config, values), at);
    }
    for (const at of hits) context.setTimeout(() => drum.triggerAttack(note, at, 1), at - 0.02);
    return ((await context.render()) as unknown as AudioBuffer).getChannelData(0);
  } finally {
    random.mockRestore();
    Tone.setContext(outer);
  }
}

const difference = (a: Float32Array, b: Float32Array, from = 0, to = 1): number => {
  let most = 0;
  for (let i = Math.round(from * 48000); i < to * 48000; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
  return most;
};

/** Targets whose low and high turn give the same hit. */
async function deaf(name: string, only = /./): Promise<string[]> {
  const same: string[] = [];
  const targets = targetsOf(configs[name]).filter((t) => only.test(t));
  expect(targets.length).toBeGreaterThan(0);
  for (const target of targets) {
    const low = await render(configs[name], [[0, [[target, 0.1]]]]);
    const high = await render(configs[name], [[0, [[target, 0.9]]]]);
    if (!(difference(low, high) > 0.01)) same.push(target);
  }
  return same;
}

describe('a macro or modulator on a drum knob is heard on the next hit', () => {
  it('Synare: every target', async () => { expect(await deaf('Synare')).toEqual([]); }, 300000);
  it('Drum Machine: the knobs of the kick, the snare and the hi-hat', async () => {
    expect(await deaf('kick', /kick/)).toEqual([]);
    expect(await deaf('snare', /snare/)).toEqual([]);
    expect(await deaf('hihat', /hihat/)).toEqual([]);
  }, 300000);
  it('TR-808: every target', async () => { expect(await deaf('TR808')).toEqual([]); }, 300000);
  it('ReBirth 808 and 909: the kick takes a sum by its name', async () => {
    const { ReBirthDrumSynth } = await import('@/engine/rebirthdrums/ReBirthDrumSynth');
    for (const kit of ['808', '909'] as const) {
      const drum = new ReBirthDrumSynth(kit, {}, new OfflineAudioContext(1, 4800, 48000));
      const stored = { id: 1, synthType: `ReRebirth${kit}`, [`rebirth${kit}`]: { bdDecay: 0.6 } } as unknown as InstrumentConfig;
      send(drum, stored, [[`rebirth${kit}.bdDecay`, 0.1]]);
      expect(drum.get('bdDecay')).toBeCloseTo(0.1);
    }
  }, 300000);
  it('TR-909: the hit takes the sums in panel units', async () => {
    const { TR909Synth } = await import('@/engine/tr909/TR909Synth');
    const trigger = vi.spyOn(TR909Synth.prototype, 'trigger').mockImplementation(() => undefined as never);
    await render(configs.TR909, [[0, [['tr909.kick.decay', 0.9], ['tr909.kick.tune', 0.1]]]]);
    expect(trigger.mock.calls.at(-1)?.[2]).toMatchObject({ decay: 90, tune: 10, level: 80 });
    trigger.mockRestore();
  }, 300000);
});

describe('hits in a row on the Synare', () => {
  it('take a new sum each, and a sum during a sweep leaves the sounding hit alone', async () => {
    const plain = await render(configs.Synare, [], [0.3, 0.7]);
    const moved = await render(configs.Synare, [[0.32, [['synare.oscillator.tune', 0.6], ['synare.filter.cutoff', 0.8]]]], [0.3, 0.7]);
    expect(difference(plain, moved, 0.3, 0.34)).toBe(0);
    expect(difference(plain, moved, 0.7, 1)).toBeGreaterThan(0.01);
  }, 300000);

  it('sound as stored once the modulation is back at the knobs', async () => {
    const { storedKnob } = await import('../modulationState');
    const at = (parameter: string): [string, number] => [parameter, storedKnob(parameter, configs.Synare)!];
    const plain = await render(configs.Synare, []);
    const back = await render(configs.Synare, [[0, [['synare.oscillator.tune', 0.9]]], [0.1, [at('synare.oscillator.tune')]]]);
    expect(difference(plain, back)).toBe(0);
  }, 300000);

  it('noise colour, which the synth never reads, is no target', () => {
    expect(targetsOf(configs.Synare)).not.toContain('synare.noise.color');
  });
});
