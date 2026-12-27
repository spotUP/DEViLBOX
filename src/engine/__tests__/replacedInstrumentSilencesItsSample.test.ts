/**
 * The replayer tells libopenmpt which instruments a synth plays, so their samples stay silent
 * (replacedInstrumentSampleIsSilent.test.ts measures that they do). Covers both ways an instrument becomes a synth:
 * already one in the opened song, and changed while the song plays. Real replayer, stub engine.
 */
import { describe, it, expect, vi } from 'vitest';
import { TrackerReplayer, getTrackerReplayer } from '../TrackerReplayer';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import type { TrackerSong } from '../TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';

const stub = vi.hoisted(() => ({
  startWithCoordinator: vi.fn(async (_coordinator: unknown, _opts: { silentInstruments?: number[] }) => ({ started: true })),
  setSilentInstruments: vi.fn(),
  addIsolation: vi.fn(), removeIsolation: vi.fn(),
  getWorkletNode: vi.fn(() => null), getAudioContext: vi.fn(() => null),
  isAvailable: vi.fn(() => true),
  isPlaying: vi.fn(() => false),
  stop: vi.fn(), onPosition: null, onPositionTick: null, onEnded: null,
}));

vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({ LibopenmptEngine: { getInstance: () => stub }, getLibopenmptSync: () => stub }));
// Tone needs a Web Audio context the test host lacks: the replayer's own nodes are inert stand-ins.
vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 0, getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, k) => (k === 'instancesOf' ? () => [] : k === 'preloadInstruments' ? async () => {} : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const instruments = [
  { id: 1, name: 'drum', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 },
  { id: 2, name: 'bass', type: 'synth', synthType: 'MonoSynth', effects: [], volume: 0, pan: 0 },
] as unknown as InstrumentConfig[];
const song = (own: InstrumentConfig[]): TrackerSong => ({
  name: 'x', format: 'MOD', patterns: [{ id: 'p0', name: 'p0', length: 4, channels: [] }], instruments: own,
  songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
  libopenmptFileData: new ArrayBuffer(16),
} as unknown as TrackerSong);
const startedWith = () => stub.startWithCoordinator.mock.calls.at(-1)?.[1].silentInstruments;

describe('libopenmpt is told which instruments a synth replaced', () => {
  it('at Play of an opened song, and when a type changes while it plays', async () => {
    useInstrumentStore.getState().loadInstruments(instruments);
    await Promise.resolve(); // the store takes the instruments a microtask later
    const replayer = new TrackerReplayer();
    replayer.loadSong(song(instruments));
    await replayer.play();
    expect(startedWith()).toEqual([2]);

    await vi.waitFor(() => {
      replayer.markInstrumentReplaced(1);
      expect(stub.setSilentInstruments).toHaveBeenLastCalledWith([2, 1]);
    });
    replayer.unmarkInstrumentReplaced(2);
    expect(stub.setSilentInstruments).toHaveBeenLastCalledWith([1]);
    replayer.stop();

    // A deck plays another song: the tracker's synth on instrument 2 must not silence the deck's sample 2.
    const deck = new TrackerReplayer({ connect() {} } as never);
    deck.loadSong(song([instruments[0], { ...instruments[0], id: 2 }]));
    await deck.play();
    expect(startedWith()).toEqual([]);
    deck.stop();
  });

  // HYBRID-LIVE-SWAP-FROZEN-SONG: the live song holds the store's own frozen array, and writing into it threw.
  it('when the type changes in the store, whose instruments are frozen', async () => {
    useInstrumentStore.getState().loadInstruments([instruments[0], { ...instruments[0], id: 2 }]);
    await Promise.resolve();
    const own = useInstrumentStore.getState().instruments;
    expect(Object.isFrozen(own)).toBe(true);
    const replayer = getTrackerReplayer();
    replayer.loadSong(song(own));
    await replayer.play();
    expect(startedWith()).toEqual([]);
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});

    useInstrumentStore.getState().updateInstrument(1, { synthType: 'MonoSynth' });
    expect(replayer.getSong()!.instruments.map((i) => i.synthType)).toEqual(['MonoSynth', 'Sampler']);
    expect(stub.setSilentInstruments).toHaveBeenLastCalledWith([1]);
    expect(replayer.loadedInstruments, 'what the engine loaded').toBe(own);
    useInstrumentStore.getState().updateInstrument(1, { synthType: 'Sampler' });
    expect(stub.setSilentInstruments).toHaveBeenLastCalledWith([]);
    expect(reported.mock.calls.filter(([text]) => String(text).includes('playing song'))).toEqual([]);

    const fault = new TypeError('a fault in the replayer');
    vi.spyOn(replayer, 'updateInstrument').mockImplementationOnce(() => { throw fault; });
    useInstrumentStore.getState().updateInstrument(1, { synthType: 'FMSynth' });
    expect(reported).toHaveBeenCalledWith(expect.stringContaining('playing song'), fault);
    reported.mockRestore();
    replayer.stop();
  });
});
