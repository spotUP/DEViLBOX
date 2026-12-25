/**
 * SID-KEEPS-PLAYING (owner 2026-12-09): "SIDs keep playing even after loading a new song after them."
 *
 * Play reloads the song (usePatternPlayback -> TrackerReplayer.loadSong), and loadSong stops WITHOUT the
 * native stop, so singleton WASM engines keep their state for the play that follows. The C64 SID engine is
 * not a singleton: startNativeEngines makes a new one per start and only the replayer holds it. A SID held
 * across loadSong was never stopped when the next song played. This drives that order with the REAL
 * TrackerReplayer.loadSong / play; the audio graph and the engine start are fakes.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } gain = { value: 1, setValueAtTime() {}, rampTo() {} }; }
  return {
    ...actual,
    Gain: Node,
    Panner: Node,
    Player: Node,
    ToneAudioNode: Node,
    start: async () => {},
    getTransport: () => ({ bpm: { value: 125 }, loop: false, cancel() {}, stop() {}, position: 0 }),
    getContext: () => ({ rawContext: { state: 'running', currentTime: 0 }, lookAhead: 0, resume: async () => {} }),
    setContext: () => {},
    now: () => 0,
  };
});

vi.mock('@utils/ios-audio-unlock', () => ({ unlockIOSAudio: async () => {} }));
// play() eagerly starts the scratch capture worklet; jsdom has no AudioWorkletNode.
vi.mock('@/engine/TrackerScratchController', () => ({ getTrackerScratchController: () => ({ initScratchBuffer: async () => {} }) }));

vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: class { inputTone = { connect() {} }; outputTone = { connect() {}, disconnect() {} }; setSeparation() {} dispose() {} },
}));

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ masterInput: { connect() {} } } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : async () => undefined),
  }),
}));

const fakeSid = vi.hoisted(() => ({ seeks: [] as number[], canSeek: true, seek(s: number) { this.seeks.push(s); return this.canSeek; }, whenSeeked: () => new Promise<void>(() => {}), stopped: 0, disposed: 0, stop() { this.stopped++; }, dispose() { this.disposed++; } }));

vi.mock('@engine/replayer/NativeEngineRouting', async (orig) => {
  const actual = await orig<typeof import('@engine/replayer/NativeEngineRouting')>();
  return {
    ...actual,
    startNativeEngines: async (song: { format: string }) =>
      song.format === 'SID' ? { suppressNotes: true, c64SidEngine: fakeSid } : { suppressNotes: false, c64SidEngine: null },
  };
});

import { getTrackerReplayer, type TrackerSong } from '@engine/TrackerReplayer';

const songOf = (format: string) => ({
  name: format, format, patterns: [{ id: 'p0', name: '', length: 64, channels: [] }],
  instruments: [], songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
  c64SidFileData: format === 'SID' ? new Uint8Array(4) : undefined,
} as unknown as TrackerSong);

describe('a SID stops when the next song plays', () => {
  it('load SID, play, load MOD, play: the SID engine is stopped and disposed', async () => {
    const replayer = getTrackerReplayer();

    replayer.loadSong(songOf('SID'));
    await replayer.play().catch(() => {});   // the fake graph may end play() after the engine start
    expect(replayer.getC64SIDEngine()).toBe(fakeSid);
    expect(fakeSid.stopped).toBe(0);

    replayer.loadSong(songOf('MOD'));        // the reload usePatternPlayback does: no native stop
    await replayer.play().catch(() => {});

    expect(fakeSid.stopped).toBeGreaterThan(0);
    expect(fakeSid.disposed).toBeGreaterThan(0);
    expect(replayer.getC64SIDEngine()).toBeNull();
    replayer.stop();
  });

  it('load SID, play, load MOD: the SID stops at the load, before the next play', async () => {
    const replayer = getTrackerReplayer();
    replayer.loadSong(songOf('SID'));
    await replayer.play().catch(() => {});
    const stoppedBefore = fakeSid.stopped;

    replayer.loadSong(songOf('MOD'));        // a different tune: nothing of the old one may sound

    expect(fakeSid.stopped).toBeGreaterThan(stoppedBefore);
    expect(replayer.getC64SIDEngine()).toBeNull();
    replayer.stop();
  });
});

describe('a SID starts at the position the song starts from', () => {
  const twoPositions = () => ({ ...songOf('SID'), songPositions: [0, 0, 0], songLength: 3 }) as TrackerSong;

  // Every tune started at its beginning while the rows started at the position.
  it.each([[true, 2], [false, 0]])('engine with seek %s: the rows start at position %i', async (canSeek, position) => {
    const replayer = getTrackerReplayer();
    fakeSid.canSeek = canSeek;
    fakeSid.seeks.length = 0;
    replayer.loadSong(twoPositions());
    replayer.seekTo(2, 0);
    await replayer.play().catch(() => {});
    expect(fakeSid.seeks).toEqual([2 * 64 * 0.12]);
    expect(replayer.getCurrentPosition()).toBe(position);
    replayer.stop();
  });
});
