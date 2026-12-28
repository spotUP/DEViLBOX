/**
 * Owner test 2026-12-26, "render sample has correct octave but plays louder": a key plays the sample Render Pattern to
 * Sample makes as loud as the rows were recorded. The take goes through the real engine twice, offline: once where it
 * was recorded (into the master effects), once as a key on the instrument storeTake made.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { audioLoadsSettled } from '@/test/audio/realWebAudio';
import { renderOnEngine, warmEngineModules, WARM_ENGINE_TIMEOUT_MS, type Stereo } from '@/engine/__tests__/offlineEngineRender';
import { createWavFile } from '@lib/import/InstrumentConverter';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { TakeDestination } from '../renderRowsToSample';

const SR = 48000, HZ = 220;
beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

/** Two seconds of sine, `right` against the left side. */
function takeOf(peak: number, right = 1): AudioBuffer {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: 2 * SR, sampleRate: SR });
  [peak, peak * right].forEach((a, c) => buffer.getChannelData(c).set(Float32Array.from({ length: 2 * SR }, (_, i) => a * Math.sin(2 * Math.PI * HZ * i / SR))));
  return buffer;
}
/** Both sides' level (dB) once the note stands, before the sample can have ended at four times its speed. */
const levels = (sound: Stereo): number[] => sound.map((x) => {
  const part = x.subarray(0.1 * SR, 0.4 * SR);
  return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length + 1e-20);
});

/** A sample of an imported module: silent, so an overdub is the take alone. */
const trackerSample = (defaultVolume: number, extra: Partial<InstrumentConfig> = {}, metadata: object = {}, sample: object = {}): InstrumentConfig => ({
  id: 1, name: 'i', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0,
  sample: { url: '', audioBuffer: createWavFile(new Int16Array(3 * SR), SR), baseNote: 'C3', detune: 0, loop: false, loopStart: 0, loopEnd: 0, playbackRate: 1, reverse: false, sampleRate: 8287, ...sample },
  metadata: { importedFrom: 'MOD', modPlayback: { usePeriodPlayback: true, periodMultiplier: 3546895, finetune: 0, defaultVolume }, ...metadata },
  parameters: {}, ...extra,
} as unknown as InstrumentConfig);
const added = (volume: number, sample: object = {}): InstrumentConfig => trackerSample(64, { volume }, { importedFrom: undefined, modPlayback: undefined }, { sampleRate: SR, ...sample });

const recorded = (take: () => AudioBuffer) => renderOnEngine(added(0), (engine) => {
  const input = (engine.masterEffectsInput as unknown as { input: AudioNode & { input?: AudioNode } }).input;
  const node = input.input ?? input;
  const source = new AudioBufferSourceNode(node.context, { buffer: take() });
  source.connect(node);
  source.start();
}, 0.6, SR);

const onTheKey = (take: () => AudioBuffer, destination: TakeDestination, before: InstrumentConfig, amiga: boolean, mono: boolean) =>
  renderOnEngine(before, async (engine) => {
    engine.amigaPeriodSong = amiga;
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    await import('@engine/registry/builtin');
    const { storeTake } = await import('../renderRowsToSample');
    useInstrumentStore.getState().setCurrentInstrument(before.id);
    const { id } = (await storeTake(take(), destination, { name: 'take', mono }))!;
    const inst = useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
    engine.invalidateInstrument(id);
    await engine.preloadInstruments([inst]);
    await audioLoadsSettled();
    engine.triggerNoteAttack(id, inst.sample!.baseNote, 0, 1, inst);
  }, 0.6, SR);

describe('a key plays a rendered take as loud as it was recorded', () => {
  const cases: Array<[string, TakeDestination, InstrumentConfig, boolean, { peak?: number; right?: number; mono?: boolean }?]> = [
    ['a new instrument', 'new', added(0), true],
    ['a new instrument, mono', 'new', added(0), true, { mono: true }],
    ['a new instrument, rows louder on the left', 'new', added(0), true, { right: 0.25 }],
    ['the current instrument, a MOD sample', 'replace', trackerSample(64), true],
    ['the current instrument, a MOD sample at default volume 20 and a moved volume', 'replace', trackerSample(20, { volume: -9 }, { loadedVolume: 0 }), true],
    ['the current instrument, an empty MOD slot at default volume 0', 'replace', trackerSample(0), true],
    ['the current instrument, an XM sample panned left', 'replace', trackerSample(32, { pan: -80 }), false],
    ['the current instrument, a sample added in the editor', 'replace', added(-16), true],
    ['overdub onto a MOD sample at default volume 40', 'overdub', trackerSample(40), true],
    ['overdub onto an XM sample with a moved volume', 'overdub', trackerSample(32, { volume: -6 }, { loadedVolume: 0 }), false],
    ['overdub onto a looped sample added in the editor', 'overdub', added(-8, { loop: true, loopType: 'forward', loopStart: 0, loopEnd: 3 * SR }), true],
  ];
  it.each(cases)('%s', async (_name, destination, before, amiga, { peak = 0.2, right = 1, mono = false } = {}) => {
    const rows = levels(await recorded(() => (mono ? takeOf(peak) : takeOf(peak, right))));
    const key = levels(await onTheKey(() => takeOf(peak, right), destination, before, amiga, mono));
    key.forEach((v, side) => expect(Math.abs(v - rows[side])).toBeLessThan(0.5));
  }, 120000);
});
