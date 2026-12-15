/**
 * PT-1210 P2-SLIP-RESTART: F2 arms "at pattern end go to the cue pattern".
 *
 * Drives the REAL TrackerReplayer row advance on a 3-pattern classic song (4 rows each) through the
 * real DJActions.setDeckSlipRestart and the real useDJStore cue point. Only the DJ engine lookup is
 * mocked so getDeck(id).setSlipRestart lands on this replayer. A synthetic song stands in for a MOD
 * from public/data/songs: the MOD parser is not needed to prove the pattern-end jump.
 * Second case: F3 (new cue) after F2 (arm) wins, because the cue is read at pattern end.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const deck = vi.hoisted(() => ({ replayer: null as unknown as { setSlipRestart: (g: (() => number) | null) => void } }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 10, getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({ destroyModule: async () => undefined, createNewModule: async () => false }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => deck.replayer }),
  getDJEngineIfActive: () => null,
}));

import { setDeckSlipRestart } from '@/engine/dj/DJActions';
import { useDJStore } from '@/stores/useDJStore';
// After DJActions: importing TrackerReplayer first enters an import cycle that leaves DJEngine uninitialised.
import { TrackerReplayer } from '../TrackerReplayer';
import type { TrackerSong } from '../TrackerReplayer';

const pat = (id: string) => ({ id, name: id, length: 4, channels: [] });
const makeSong = (): TrackerSong => ({
  name: 'x', format: 'MOD', patterns: [pat('p0'), pat('p1'), pat('p2')], instruments: [],
  songPositions: [0, 1, 2], songLength: 3, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
} as unknown as TrackerSong);

type Internals = { advanceRow(): void; songPos: number; pattPos: number };

/** Advance rows until the song position changes; returns the new position. */
function playToPatternEnd(r: TrackerReplayer): number {
  const i = r as unknown as Internals;
  const start = i.songPos;
  for (let n = 0; n < 8 && i.songPos === start; n++) i.advanceRow();
  return i.songPos;
}

describe('PT-1210 slip restart on a real TrackerReplayer', () => {
  let replayer: TrackerReplayer;
  beforeEach(() => {
    replayer = new TrackerReplayer();
    replayer.loadSong(makeSong());
    deck.replayer = replayer;
    setDeckSlipRestart('A', false);
  });

  it('disarmed: pattern end goes to the next pattern', () => {
    expect(playToPatternEnd(replayer)).toBe(1);
  });

  it('armed with cue pattern 2: pattern 0 end jumps to 2, not 1', () => {
    useDJStore.getState().setDeckCuePoint('A', 2);
    setDeckSlipRestart('A', true);
    expect(useDJStore.getState().decks.A.slipRestartArmed).toBe(true);
    expect(playToPatternEnd(replayer)).toBe(2);
  });

  it('F3 after F2: the cue set after arming wins', () => {
    useDJStore.getState().setDeckCuePoint('A', 2);
    setDeckSlipRestart('A', true);
    useDJStore.getState().setDeckCuePoint('A', 0);
    (replayer as unknown as Internals).songPos = 1;
    expect(playToPatternEnd(replayer)).toBe(0);
  });
});
