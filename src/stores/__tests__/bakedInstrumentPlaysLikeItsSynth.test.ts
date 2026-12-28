/**
 * Bake Pro and Bake Lite end to end: real store, real ToneEngine, real Tone, rendered offline (no device is opened).
 *
 * What went wrong: ToneEngine threw away the fresh sample links of a baked instrument, so it was silent; a saved
 * Pro bake kept links that die with the page; natural notes were named "C-4", which Tone reads as octave -4; the
 * instrument volume was printed and then applied again by the sampler; NoiseSynth got a note where it takes a time;
 * PolySynth, PluckSynth, ChipSynth and DrumMachine got the release time where they take a note.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import { CHIPSYNTH_PRESETS } from '@/constants/synthPresets/chipsynth';
import { DEFAULT_CHIP_SYNTH } from '@typedefs/instrument/defaults';
import { DRUM_MACHINE_PRESETS } from '@/constants/synthPresets/drumMachine';
import { resetStore } from './_harness';

type Sampler = import('tone').Sampler;
let Tone: typeof import('tone');
let engine: ReturnType<typeof import('@engine/ToneEngine')['getToneEngine']>;
let useInstrumentStore: typeof import('../useInstrumentStore')['useInstrumentStore'];
let useTrackerStore: typeof import('../useTrackerStore')['useTrackerStore'];
let instrumentToSave: typeof import('@/lib/song/snapshotSong')['instrumentToSave'];
let notify: typeof import('../useNotificationStore')['notify'];

beforeAll(async () => {
  installRealWebAudio();
  // Tone builds the worklets of an offline render (comb filter, bit crusher) only on a secure page, as the app is.
  window.isSecureContext = true;
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Tone = await import('tone');
  engine = (await import('@engine/ToneEngine')).getToneEngine();
  ({ useInstrumentStore } = await import('../useInstrumentStore'));
  ({ useTrackerStore } = await import('../useTrackerStore'));
  ({ instrumentToSave } = await import('@/lib/song/snapshotSong'));
  ({ notify } = await import('../useNotificationStore'));
}, 300000);

const config = (synthType: string, extra: object = {}): InstrumentConfig => ({
  id: 1, name: 'lead', type: 'synth', synthType, volume: -12, pan: 0, effects: [],
  oscillator: { type: 'sawtooth', detune: 0, octave: 0 },
  envelope: { attack: 5, decay: 200, sustain: 60, release: 100 },
  ...extra,
} as unknown as InstrumentConfig);

const store = () => useInstrumentStore.getState();
const current = () => store().instruments.find((i) => i.id === 1)!;
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Song using instrument 1 on these grid notes (49 = C-4). */
const song = (notes: number[]) => {
  const patterns = structuredClone(useTrackerStore.getState().patterns);
  notes.forEach((note, i) => Object.assign(patterns[0].channels[0].rows[i], { note, instrument: 1 }));
  useTrackerStore.setState({ patterns });
};

/** The sampler the engine plays instrument 1 with, once its audio is loaded: the notes it holds, and each one's sound. */
async function playing(): Promise<{ notes: number[]; sound: (midi: number) => Float32Array }> {
  const sampler = engine.getInstrument(1, current()) as unknown as Sampler;
  const buffers = (sampler as unknown as { _buffers: { _buffers: Map<string, { getChannelData(c: number): Float32Array }> } })._buffers;
  expect(sampler).toBeInstanceOf(Tone.Sampler);
  await vi.waitFor(() => expect(buffers._buffers.size > 0 && sampler.loaded).toBe(true), { timeout: 5000 });
  const gain = Tone.dbToGain(sampler.volume.value);
  return {
    notes: [...buffers._buffers.keys()].map(Number).sort((a, b) => a - b),
    sound: (midi) => buffers._buffers.get(String(midi))!.getChannelData(0).map((v) => v * gain),
  };
}

/** The synth itself, held for a second, as the engine sounds it. */
const synthSound = async (inst: InstrumentConfig, note: string): Promise<Float32Array> => {
  const { InstrumentFactory } = await import('@engine/InstrumentFactory');
  const buffer = await Tone.Offline(() => {
    const synth = InstrumentFactory.createInstrument(inst) as unknown as import('tone').MonoSynth;
    synth.connect(Tone.getDestination());
    synth.triggerAttack(note, 0);
    synth.triggerRelease(1);
  }, 2);
  return buffer.getChannelData(0) as Float32Array;
};
/** Largest difference between two sounds, against the level of the second. */
const difference = (a: Float32Array, b: Float32Array) => peak(a.map((v, i) => v - b[i])) / peak(b);

describe('a baked instrument plays like its synth', { timeout: 60000 }, () => {
  beforeEach(() => {
    resetStore(useInstrumentStore);
    resetStore(useTrackerStore);
    engine.invalidateInstrument(1);
    useInstrumentStore.setState({ instruments: [config('MonoSynth')] });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('Lite: the engine holds the print', async () => {
    await store().bakeInstrument(1, 'lite');
    expect((await playing()).notes).toEqual([60]);
  });

  it('Pro: the engine holds one print per used note, each at its own pitch', async () => {
    song([49, 50]);
    await store().bakeInstrument(1, 'pro');
    const { notes, sound } = await playing();
    expect(notes).toEqual([60, 61]);
    const scaled = (x: Float32Array) => { const top = peak(x); return x.map((v) => v / top); };
    expect(difference(scaled(sound(60)), scaled(await synthSound(config('MonoSynth'), 'C4')))).toBeLessThan(0.01);
    expect(difference(scaled(sound(61)), scaled(await synthSound(config('MonoSynth'), 'C#4')))).toBeLessThan(0.01);
  });

  it.each([-24, -12, 0])('plays as loud as the synth at volume %d dB', async (volume) => {
    useInstrumentStore.setState({ instruments: [config('MonoSynth', { volume })] });
    await store().bakeInstrument(1, 'lite');
    expect(difference((await playing()).sound(60), await synthSound(config('MonoSynth', { volume }), 'C4'))).toBeLessThan(0.01);
  });

  it('does not clip a print above full scale', async () => {
    const loud = Tone.getContext().rawContext.createBuffer(1, 48000, 48000);
    loud.getChannelData(0).fill(5);
    vi.spyOn(engine, 'bakeInstrument').mockResolvedValue(loud);
    await store().bakeInstrument(1, 'lite');
    expect((await playing()).sound(60)[24000]).toBeCloseTo(5, 2);
  });

  it('Pro: sounds again after save and load', async () => {
    song([49, 50]);
    await store().bakeInstrument(1, 'pro');
    const live = current();
    const saved = JSON.parse(JSON.stringify(instrumentToSave(live))) as InstrumentConfig;
    expect(JSON.stringify(saved)).not.toContain('blob:');
    // a song saved before the fix holds the dead links
    for (const file of [saved, JSON.parse(JSON.stringify(live)) as InstrumentConfig]) {
      store().loadInstruments([file], { skipPreload: true });
      await Promise.resolve();
      await store().autoBakeInstruments();
      expect((await playing()).notes).toEqual([60, 61]);
    }
  });

  it('Pro without notes in the song: bakes one note and says so', async () => {
    const said = vi.spyOn(notify, 'warning');
    await store().bakeInstrument(1, 'pro');
    expect(said).toHaveBeenCalledWith(expect.stringContaining('lead'));
    expect((await playing()).notes).toEqual([60]);
  });

  it('says so when a bake fails and keeps the synth', async () => {
    const said = vi.spyOn(notify, 'error');
    vi.spyOn(engine, 'bakeInstrument').mockRejectedValue(new Error('no'));
    await store().bakeInstrument(1, 'lite');
    expect(said).toHaveBeenCalled();
    expect(current().synthType).toBe('MonoSynth');
  });

  const chip = CHIPSYNTH_PRESETS.map((p) => [`ChipSynth ${p.name}`, config('ChipSynth', { chipSynth: { ...DEFAULT_CHIP_SYNTH, ...p.config } })] as const);
  const drums = DRUM_MACHINE_PRESETS.map((p) => [`DrumMachine ${p.name}`, config('DrumMachine', { drumMachine: p.config })] as const);
  it.each([
    ...['NoiseSynth', 'PluckSynth', 'MetalSynth', 'MembraneSynth', 'Synth', 'PolySynth'].map((t) => [t, config(t)] as const),
    ...chip, ...drums,
  ])('prints sound: %s', async (_name, inst) => {
    const print = (await engine.bakeInstrument(inst, 2, 'C4')).getChannelData(0);
    console.info(`[print] ${_name}: peak ${peak(print).toFixed(4)}`);
    expect(peak(print)).toBeGreaterThan(0.001);
  });

  it('releases a polyphonic synth after a second', async () => {
    const print = (await engine.bakeInstrument(config('PolySynth'), 2, 'C4')).getChannelData(0);
    expect(peak(print.slice(-print.length / 8))).toBeLessThan(peak(print) * 0.01);
  });

  describe('a synth that runs in its own live engine', () => {
    let liveBake: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      const output = Tone.getContext().rawContext.createGain();
      vi.spyOn(engine, 'getInstrument').mockReturnValue({ output, triggerAttack() {}, triggerRelease() {} } as never);
      const tone = Tone.getContext().rawContext.createBuffer(1, 4800, 48000);
      tone.getChannelData(0).fill(0.5);
      liveBake = vi.spyOn(engine, 'liveBakeInstrument').mockResolvedValue(tone);
      useInstrumentStore.setState({ instruments: [config('Helm')] });
    });

    it('keeps its print in the saved song', async () => {
      const offline = vi.spyOn(engine, 'bakeInstrument');
      await store().bakeInstrument(1, 'lite');
      const saved = JSON.parse(JSON.stringify(instrumentToSave(current()))) as InstrumentConfig;
      expect(saved.sample?.url).toMatch(/^data:audio\/wav;base64,/);
      useInstrumentStore.setState({ instruments: [saved] });
      await store().autoBakeInstruments();
      expect(current().sample?.url).toBe(saved.sample?.url);
      expect(offline).not.toHaveBeenCalled();
      expect(liveBake).toHaveBeenCalledTimes(1);
    });

    it('comes back as the synth from an older song that lost the print', async () => {
      const offline = vi.spyOn(engine, 'bakeInstrument');
      const { id: _id, ...synth } = config('Helm');
      useInstrumentStore.setState({ instruments: [config('Sampler', {
        sample: { url: '', baseNote: 'C4' },
        metadata: { preservedSynth: { synthType: 'Helm', config: synth, bakeType: 'lite' } },
      })] });
      await store().autoBakeInstruments();
      expect(offline).not.toHaveBeenCalled();
      expect(current().synthType).toBe('Helm');
    });
  });
});
