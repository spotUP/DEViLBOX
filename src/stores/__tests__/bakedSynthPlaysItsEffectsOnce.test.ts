/**
 * Bake on a Tone synth printed the instrument's effects into the sample while the baked sampler kept the same
 * effects live, so every effect was heard twice. The print is dry (as the live bake of a WASM synth always was);
 * the effects stay on the instrument, live and editable.
 *
 * Real store and real ToneEngine.bakeInstrument on real Tone, rendered offline: no device is opened.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import { resetStore } from './_harness';

const engine = vi.hoisted(() => ({
  bakeInstrument: vi.fn(),
  getInstrument: () => ({}), // a Tone synth: not a DevilboxSynth, so the store takes the offline bake
  invalidateInstrument: () => {},
  rebuildInstrumentEffects: async () => {},
}));
vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<typeof import('@engine/ToneEngine')>()),
  getToneEngine: () => engine,
}));

let useInstrumentStore: typeof import('../useInstrumentStore')['useInstrumentStore'];
let instrumentToSave: typeof import('@/lib/song/snapshotSong')['instrumentToSave'];
let render: (config: InstrumentConfig, duration: number, note: string) => Promise<AudioBuffer>;
/** The synth alone, no effects: what a print must hold. */
let renderDry: () => Promise<AudioBuffer>;
let prints: AudioBuffer[];

beforeAll(async () => {
  installRealWebAudio();
  const Tone = await import('tone');
  const { InstrumentFactory } = await import('@engine/InstrumentFactory');
  renderDry = async () => await Tone.Offline(() => {
    const dry = InstrumentFactory.createInstrument(synth([])) as unknown as import('tone').MonoSynth;
    dry.connect(Tone.getDestination());
    dry.triggerAttack('C4', 0);
    dry.triggerRelease(1);
  }, 2) as unknown as AudioBuffer;
  const { ToneEngine } = await vi.importActual<typeof import('@engine/ToneEngine')>('@engine/ToneEngine');
  render = (config, duration, note) => ToneEngine.prototype.bakeInstrument.call(engine as never, config, duration, note);
  ({ useInstrumentStore } = await import('../useInstrumentStore'));
  ({ instrumentToSave } = await import('@/lib/song/snapshotSong'));
}, 300000);

const EFFECTS = [
  { id: 'fx', category: 'tonejs', type: 'Distortion', enabled: true, wet: 100, parameters: { drive: 0.9 } },
] as InstrumentConfig['effects'];
const synth = (effects: InstrumentConfig['effects']): InstrumentConfig => ({
  id: 1, name: 'lead', type: 'synth', synthType: 'MonoSynth', volume: -12, pan: 0, effects,
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 },
  envelope: { attack: 5, decay: 200, sustain: 60, release: 100 },
} as InstrumentConfig);

const current = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const samples = (b: AudioBuffer) => b.getChannelData(0);
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Largest difference between two renders, against the level of the second. */
const difference = (a: AudioBuffer, b: AudioBuffer) =>
  peak(samples(a).map((v, i) => v - samples(b)[i])) / peak(samples(b));

describe('a baked Tone synth plays its effects once', { timeout: 60000 }, () => {
  let dry: AudioBuffer;
  beforeEach(async () => {
    resetStore(useInstrumentStore);
    prints = [];
    engine.bakeInstrument.mockImplementation(async (config, duration, note) => {
      const buffer = await render(config, duration, note);
      prints.push(buffer);
      return buffer;
    });
    dry = await renderDry();
    expect(peak(samples(dry))).toBeGreaterThan(0.001);
    useInstrumentStore.setState({ instruments: [synth(EFFECTS)] });
    await useInstrumentStore.getState().bakeInstrument(1, 'lite');
  }, 60000);

  it('prints the synth dry and keeps the effects live on the sampler', () => {
    expect(current().synthType).toBe('Sampler');
    expect(current().effects).toEqual(EFFECTS);
    expect(prints).toHaveLength(1);
    expect(difference(prints[0], dry)).toBeLessThan(0.001);
  });

  it('bakes a synth without effects', async () => {
    useInstrumentStore.setState({ instruments: [synth([])] });
    await useInstrumentStore.getState().bakeInstrument(1, 'lite');
    expect(current().synthType).toBe('Sampler');
    expect(difference(prints[1], dry)).toBeLessThan(0.001);
  });

  it('prints dry again when a saved baked song is loaded', async () => {
    const saved = JSON.parse(JSON.stringify(instrumentToSave(current()))) as InstrumentConfig;
    expect(saved.sample?.url).toBe('');
    useInstrumentStore.setState({ instruments: [saved] });
    await useInstrumentStore.getState().autoBakeInstruments();
    expect(current().sample?.url).toMatch(/^blob:/);
    expect(current().effects).toEqual(EFFECTS);
    expect(prints).toHaveLength(2);
    expect(difference(prints[1], dry)).toBeLessThan(0.001);
  });

  it('gives back the synth and its effects on unbake', () => {
    useInstrumentStore.getState().unbakeInstrument(1);
    expect(current().synthType).toBe('MonoSynth');
    expect(current().effects).toEqual(EFFECTS);
    expect(current().sample).toBeUndefined();
    expect(current().metadata?.preservedSynth).toBeUndefined();
  });
});
