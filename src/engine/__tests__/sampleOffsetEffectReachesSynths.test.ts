/**
 * 9xx never left the replayer on a synth instrument: it passed no start offset to the engine, so a MAME sample chip
 * always played its sample from the beginning.
 */
import { describe, it, expect, vi } from 'vitest';
import { TrackerReplayer } from '../TrackerReplayer';
import type { TrackerSong } from '../TrackerReplayer';
import { MAMEBaseSynth } from '../mame/MAMEBaseSynth';
import { useTrackerStore } from '@/stores/useTrackerStore';

const clock = vi.hoisted(() => ({ t: 10 }));
const triggerNote = vi.hoisted(() => vi.fn());

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => clock.t, getDraw: () => ({ schedule() {} }), getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'triggerNote' ? triggerNote : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  // No AudioWorklet in node: every scratch-buffer method is a no-op.
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({ destroyModule: async () => undefined, createNewModule: async () => false }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

type Cell = { note?: number; instrument?: number; effTyp?: number; eff?: number; effTyp2?: number; eff2?: number };

/** The sample offsets of the notes of one channel. */
async function offsets(cells: Cell[]) {
  vi.useFakeTimers();
  triggerNote.mockClear();
  const rows = Array.from({ length: 64 }, (_, i) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...cells[i] }));
  const patterns = [{ id: 'p0', name: 'p0', length: 64, channels: [{ id: 'c0', name: 'c0', rows, volume: 100, pan: 0 }] }];
  useTrackerStore.setState({ patterns: patterns as never }); // the replayer takes its rows from the live patterns
  const replayer = new TrackerReplayer();
  replayer.loadSong({
    name: 'x', format: 'XM', patterns,
    instruments: [{ id: 3, name: 'chip', type: 'synth', synthType: 'MAMEC352', effects: [], parameters: {} }],
    songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 1, initialSpeed: 1, initialBPM: 125,
  } as unknown as TrackerSong);
  await replayer.play();
  for (let i = 0; i < 40; i++) { clock.t += 0.02; vi.advanceTimersByTime(20); }
  replayer.stop();
  await vi.dynamicImportSettled();
  vi.useRealTimers();
  // Argument 10 of ToneEngine.triggerNote is the sample offset
  return triggerNote.mock.calls.slice(0, cells.length).map((call) => call[10]);
}

const note = { note: 49, instrument: 3 };

describe('9xx on a synth instrument', () => {
  it('reaches the engine in samples, and 900 repeats it', async () => {
    expect(await offsets([{ ...note }, { ...note, effTyp: 9, eff: 4 }, { ...note }, { ...note, effTyp: 9, eff: 0 }, { ...note, effTyp2: 9, eff2: 0x10 }]))
      .toEqual([0, 1024, 0, 1024, 4096]);
  });

  it('of a native Furnace song is left to its own sequencer', () => {
    const { rowSampleOffset } = TrackerReplayer.prototype as unknown as { rowSampleOffset(ch: object, row: object, effect: number, param: number): number };
    const offset = (song: object) => rowSampleOffset.call({ song, flow: {} }, {}, {}, 9, 4);
    expect([offset({}), offset({ furnaceNative: {} })]).toEqual([1024, 0]);
  });

  it('is handed to a MAME chip before its note, and cleared for a note without one', async () => {
    const { ToneEngine } = await vi.importActual<typeof import('../ToneEngine')>('../ToneEngine');
    const chip = Object.assign(Object.create(MAMEBaseSynth.prototype) as MAMEBaseSynth, { setSampleOffset: vi.fn(), triggerAttack: vi.fn(), triggerAttackRelease: vi.fn() });
    const engine = new Proxy({}, { get: (_t, key) => (key === 'getSafeTime' ? (t: number) => t : key === 'getInstrument' ? () => chip : () => undefined) });
    const config = { id: 3, name: 'chip', type: 'synth', synthType: 'MAMEC352', effects: [] };
    for (const offset of [1024, undefined]) {
      try {
        ToneEngine.prototype.triggerNote.call(engine as never, 3, 'C-4', 0.1, 1, 1, config as never, false, false, 0, undefined, offset);
      } catch { /* the voice bookkeeping after the hand-over needs a whole engine */ }
    }
    expect(vi.mocked(chip.setSampleOffset).mock.calls).toEqual([[1024], [0]]);
  });
});
