/**
 * The macros of a MAME chip instrument never ran: ToneEngine.processInstrumentTicks had no caller. The real replayer
 * now ticks them once per tracker tick, and leaves songs without such macros alone.
 */
import { describe, it, expect, vi } from 'vitest';
import { TrackerReplayer } from '../TrackerReplayer';
import type { TrackerSong } from '../TrackerReplayer';
import { MAMEBaseSynth } from '../mame/MAMEBaseSynth';
import { setMAMEChipMacro } from '../tone/SynthParameterUpdates';

const clock = vi.hoisted(() => ({ t: 10 }));

const ticked = vi.hoisted(() => vi.fn());

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => clock.t, getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'processInstrumentTicks' ? ticked : () => undefined) });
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


const song = (parameters: object): TrackerSong => ({
  name: 'x', format: 'XM', patterns: [{ id: 'p0', name: 'p0', length: 64, channels: [] }],
  instruments: [{ id: 3, name: 'chip', type: 'synth', synthType: 'MAMEASC', effects: [], parameters }],
  songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
} as unknown as TrackerSong);

async function play(parameters: object) {
  vi.useFakeTimers();
  ticked.mockClear();
  const tick = vi.spyOn(TrackerReplayer.prototype as unknown as { processTick(t: number): void }, 'processTick');
  const replayer = new TrackerReplayer();
  replayer.loadSong(song(parameters));
  await replayer.play();
  vi.advanceTimersByTime(20);
  const ticks = tick.mock.calls.map(([t]) => t);
  replayer.stop();
  await vi.dynamicImportSettled();
  tick.mockRestore();
  vi.useRealTimers();
  return ticks;
}

/** A MAME synth without its audio: only what the engine calls. */
const chip = () => Object.assign(Object.create(MAMEBaseSynth.prototype) as MAMEBaseSynth, { processTick: vi.fn(), setMacro: vi.fn() });

describe('chip macros in a playing song', () => {
  it('tick once per tracker tick, at the time of the tick', async () => {
    const ticks = await play({ macros: [{ type: 1, data: [0, 12] }] });
    expect(ticks.length).toBeGreaterThan(5);
    expect(ticked.mock.calls.map(([t]) => t)).toEqual(ticks);
  });

  it('cost nothing in a song without them', async () => {
    expect((await play({})).length).toBeGreaterThan(5);
    expect(ticked).not.toHaveBeenCalled();
  });

  it('reach every instance of the instruments of the song and no other synth', async () => {
    const { ToneEngine } = await vi.importActual<typeof import('../ToneEngine')>('../ToneEngine');
    const [shared, perChannel, otherSong] = [chip(), chip(), chip()];
    const furnace = { processTick: vi.fn() };
    const instruments = new Map<number, unknown>([[(3 << 16) | 0xFFFF, shared], [(3 << 16) | 1, perChannel], [(4 << 16) | 0xFFFF, otherSong], [(5 << 16) | 0xFFFF, furnace]]);
    ToneEngine.prototype.processInstrumentTicks.call({ instruments } as never, 1.5, new Map([[3, {}], [5, {}]]));
    expect(shared.processTick).toHaveBeenCalledExactlyOnceWith(1.5);
    expect(perChannel.processTick).toHaveBeenCalledExactlyOnceWith(1.5);
    expect(otherSong.processTick).not.toHaveBeenCalled();
    expect(furnace.processTick).not.toHaveBeenCalled(); // it has its own clock

    setMAMEChipMacro({ instruments } as never, 3, { type: 1, data: [0, 12] });
    expect(shared.setMacro).toHaveBeenCalledOnce();
    expect(perChannel.setMacro).toHaveBeenCalledOnce();
    expect(otherSong.setMacro).not.toHaveBeenCalled();
  });
});
