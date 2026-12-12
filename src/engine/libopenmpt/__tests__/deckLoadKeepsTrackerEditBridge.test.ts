/**
 * The OpenMPT edit bridge belongs to the tracker song. A DJ deck that parses
 * and loads another song must leave it as it was: before the fix the deck
 * parse (attachOpenMPTSamples) and the deck replayer's loadSong reset it, and
 * tracker edits of the MOD/XM song stopped reaching playback and saves.
 *
 * Mocks follow adoptOpenMPTModule.test.ts (soundlib) and
 * upRoughReplayerPlay.test.ts (Tone / ToneEngine for a real TrackerReplayer).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const osl = vi.hoisted(() => ({
  saved: new ArrayBuffer(4),
  loaded: [] as ArrayBuffer[],
  canBuild: false,
}));

vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({
  preloadSoundlib: async () => undefined,
  destroyModule: async () => undefined,
  createNewModule: async () => osl.canBuild,
  setSamplePreAmp: async () => true,
  setInitialSpeed: async () => true,
  setInitialTempo: async () => true,
  getNumChannels: async () => 4,
  getNumOrders: async () => 1,
  getNumPatterns: async () => 1,
  getOrderPattern: async () => 0,
  getPatternNumRows: async () => 64,
  getModuleInfo: async () => ({ numInstruments: 0, numSamples: 0 }),
  loadModule: vi.fn(async (b: ArrayBuffer) => { osl.loaded.push(b); return true; }),
  saveModule: vi.fn(async () => osl.saved),
  getSampleInfo: async () => ({ length: 0 }),
  getInstrumentSample: async (n: number) => n,
}));
vi.mock('tone', async (orig) => {
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' } }), now: () => 0, getTransport: () => ({ bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} }) };
});
vi.mock('../../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setMode() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../../ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('../../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import * as bridge from '../OpenMPTEditBridge';
import { adoptOpenMPTModule, attachOpenMPTSamples } from '@lib/import/wasm/OpenMPTConverter';
import { TrackerReplayer, type TrackerSong } from '../../TrackerReplayer';
import type * as Tone from 'tone';

const song = (format: string, extra: Partial<TrackerSong> = {}): TrackerSong => ({
  name: format, format, patterns: [{ id: `${format}-p0`, length: 64, channels: [] }], instruments: [],
  songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
  libopenmptFileData: new ArrayBuffer(8), ...extra,
} as unknown as TrackerSong);

/** The replayer releases the bridge from a dynamic import: let it settle. */
const settle = () => new Promise(r => setTimeout(r, 20));

const bridgeState = () => ({ active: bridge.isActive(), format: bridge.getFormat(), edited: bridge.hasEdits(), dirty: bridge.isDirty() });

describe('a DJ deck loading a song leaves the tracker song\'s edit bridge alone', () => {
  let tracker: TrackerSong;
  beforeEach(async () => {
    bridge.reset();
    osl.loaded.length = 0;
    osl.canBuild = false;
    tracker = song('XM');
    await adoptOpenMPTModule(tracker);
    // The adopt queues a module scan that imports the soundlib. Vitest gives a
    // second import() of a factory mock from the same module the REAL module
    // while the first is still resolving (shared callstack), so let it finish.
    await bridge.moduleScanned();
    bridge.markDirty();
    expect(bridge.isActive()).toBe(true);
  });

  it('a deck parse that loads its module into the soundlib keeps the bridge and gives the tracker module back', async () => {
    const before = bridgeState();
    const deck = song('MOD', { libopenmptFileData: new ArrayBuffer(16), instruments: [{ id: 1, synthType: 'Sampler', sample: {} }] as unknown as TrackerSong['instruments'] });
    await bridge.isolateForeignLoad(() => attachOpenMPTSamples(deck));
    // attachOpenMPTSamples loads a copy of the deck bytes (16 long; the saved tracker module is 4).
    expect(osl.loaded.map(b => b.byteLength)).toContain(16);
    expect(bridgeState()).toEqual(before);
    expect(bridge.ownsSongData(tracker.libopenmptFileData)).toBe(true);
    expect(bridge.ownsSongData(deck.libopenmptFileData)).toBe(false);
    // The soundlib holds the tracker module again: the bytes saved before the deck load.
    expect(osl.loaded.at(-1)).toBe(osl.saved);
  });

  it('a deck replayer loading another song keeps the bridge; a tracker replayer loading one releases it', async () => {
    const before = bridgeState();
    const deck = new TrackerReplayer({} as Tone.ToneAudioNode);
    deck.loadSong(song('MOD'));
    await settle();
    expect(bridgeState()).toEqual(before);
    expect(bridge.ownsSongData(tracker.libopenmptFileData)).toBe(true);

    new TrackerReplayer().loadSong(song('S3M'));
    await settle();
    expect(bridge.isActive()).toBe(false);
  });

  it('a deck play that builds its module (no module data) gives the tracker its module and bridge back', async () => {
    osl.canBuild = true;
    const before = bridgeState();
    const deckSong = { numChannels: 4, patterns: [{ id: 'deck-p0', length: 64, channels: [] }], songPositions: [0], initialSpeed: 6, initialBPM: 125 };
    const built = await bridge.createModuleForSong(deckSong, () => false, true);
    expect(built).toBeInstanceOf(ArrayBuffer);
    expect(bridgeState()).toEqual(before);
    expect(bridge.ownsSongData(tracker.libopenmptFileData)).toBe(true);
    expect(bridge.ownsSongData(built)).toBe(false);
    // The soundlib holds the tracker module again: the bytes saved before the build.
    expect(osl.loaded.at(-1)).toBe(osl.saved);

    // Control: the tracker's own build takes the bridge for the built module.
    await bridge.moduleScanned(); // the build queued a scan too (see beforeEach)
    await bridge.createModuleForSong(deckSong, () => false);
    expect(bridge.ownsSongData(tracker.libopenmptFileData)).toBe(false);
  });
});
