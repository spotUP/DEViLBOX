/**
 * The song engines (libopenmpt, the native engines, their position reports) are one set, shared by the tracker
 * replayer and every DJ deck replayer. The DJ engine is disposed when its view is left, and each deck's dispose()
 * calls stop(). Before the fix that stop ended the shared engines also for a deck that had never played: with the
 * tracker song playing (Tracker, DJ, Tracker, play, Pads, Tracker on a phone) the sound stopped and the playing row
 * stood still while the transport still said playing.
 *
 * Mocks follow deckLoadKeepsTrackerEditBridge.test.ts (Tone / ToneEngine for a real TrackerReplayer).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const routing = vi.hoisted(() => ({ stops: 0 }));

vi.mock('tone', async (orig) => {
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' } }), now: () => 0, getTransport: () => ({ bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} }) };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setMode() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('../replayer/NativeEngineRouting', async (orig) => ({
  ...(await orig<object>()),
  stopNativeEngines: () => { routing.stops++; return null; },
}));

import { TrackerReplayer, type TrackerSong } from '../TrackerReplayer';
import type * as Tone from 'tone';

const song = (): TrackerSong => ({
  name: 'deck', format: 'MOD', patterns: [{ id: 'p0', length: 64, channels: [] }], instruments: [],
  songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
} as unknown as TrackerSong);

const deckOutput = { connect() {}, disconnect() {} } as unknown as Tone.ToneAudioNode;

describe('the shared song engines end only with the programme that started them', () => {
  beforeEach(() => { routing.stops = 0; });

  it('a deck that never played leaves them running when it is stopped or disposed', () => {
    const deck = new TrackerReplayer(deckOutput);
    deck.stop();
    expect(routing.stops).toBe(0);
    deck.dispose();
    expect(routing.stops).toBe(0);
  });

  it('a deck that was started ends them with its stop, once', async () => {
    const deck = new TrackerReplayer(deckOutput);
    deck.loadSong(song());
    routing.stops = 0;
    await deck.play().catch(() => undefined);
    deck.stop();
    expect(routing.stops).toBe(1);
    deck.stop();
    expect(routing.stops).toBe(1);
  });

  it('the tracker replayer ends them with every stop', () => {
    const tracker = new TrackerReplayer();
    tracker.stop();
    expect(routing.stops).toBe(1);
  });
});
