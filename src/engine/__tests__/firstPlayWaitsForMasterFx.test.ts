/**
 * Owner, 2026-12-27: "master fx still makes songs hickup on the first play".
 *
 * On the first play of a song on an own engine two builds ran under the sounding song: the master chain that a page
 * load leaves waiting for the first gesture, and the slots for effects aimed at channels, which can only be made once
 * the engine is known. The REAL TrackerReplayer.play drives the real routing here; the engine may start only when each
 * build is finished.
 */
import { afterEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ log: [] as string[], createEffect: (): Promise<unknown> => Promise.reject(new Error('test: no effect')) }));

vi.mock('../dub/DubBus', () => ({ getActiveDubBus: () => ({ registerWholeMixTap() {}, unregisterWholeMixTap() {}, setEngineIsolation() {} }) }));
vi.mock('../replayer/editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));
vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {} } });
  const ctx = { state: 'running', rawContext: { state: 'running' }, resume: async () => undefined };
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ctx, start: async () => undefined, context: ctx, now: () => 0, getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

// Mocked whole: the real module sits in an import cycle that can leave it undefined here.
vi.mock('../InstrumentFactory', () => ({ InstrumentFactory: { createEffect: () => h.createEffect() } }));

import * as mixerStore from '@/stores/useMixerStore';
import { TrackerReplayer, type TrackerSong } from '../TrackerReplayer';
import { WASM_ENGINES } from '../replayer/wasmEngineRegistry';
import { rebuildMasterEffects, type MasterEffectsContext } from '../tone/MasterEffectsChain';
import { setPlayingIsolationEngine } from '../tone/ChannelRoutedEffects';

// Put into the engine table, not mocked as a module: several synths import the engine, and the first dynamic import
// could still get the real one.
const fakeNuade = () => {
  const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} };
  const context = { sampleRate: 48000, state: 'running', currentTime: 0, destination: {}, createAnalyser: () => ({ fftSize: 2048, context: { state: 'running' }, getFloatTimeDomainData(b: Float32Array) { b.fill(0); }, connect() {}, disconnect() {} }), createGain: () => ({ connect() {}, disconnect() {}, gain }) };
  const engine = {
    output: { context, gain, connect() {}, disconnect() {} },
    ready: async () => {}, loadTune: async () => { h.log.push('load'); }, play: () => { h.log.push('play'); },
    stop() {}, pause() {}, setGrid() {}, setPatternLoop() {}, onPositionUpdate: () => () => {},
    isAvailable: () => true, addIsolation() {}, removeIsolation() {}, getWorkletNode: () => null, getAudioContext: () => null, diagIsolation() {},
  };
  return { getInstance: () => engine, hasInstance: () => true };
};
WASM_ENGINES.find((e) => e.key === 'Nuade')!.staticRef = fakeNuade() as never;

const makeSong = (): TrackerSong => ({
  name: 'x', format: 'NUADE', patterns: [{ id: 'p0', name: 'p0', length: 4, channels: [] }], instruments: [],
  songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125, linearPeriods: false,
  nuadeFileData: new Uint8Array([1, 2, 3, 4]).buffer, nuadePlayerId: 'aprosys', nuadeFileName: 'x.aps', nuadeSubsong: 0,
} as unknown as TrackerSong);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let replayer: TrackerReplayer;

afterEach(() => { replayer.stop(); vi.restoreAllMocks(); setPlayingIsolationEngine(null); h.log.length = 0; });

it('starts the engine after the channel slots of the first play are built', async () => {
  let finish = (): void => {};
  vi.spyOn(mixerStore, 'scheduleWasmEffectRebuild').mockImplementation(() => undefined);
  vi.spyOn(mixerStore, 'rebuildWasmEffectsNow').mockImplementation(() => new Promise<void>((done) => {
    h.log.push('slots'); finish = () => { h.log.push('slots built'); done(); };
  }));
  replayer = new TrackerReplayer();
  replayer.loadSong(makeSong());
  void replayer.play();
  await vi.waitFor(() => expect(h.log.length).toBeGreaterThan(0), { timeout: 20_000 });
  await pause(100);
  finish();
  await vi.waitFor(() => expect(h.log).toContain('play'), { timeout: 5000 });
  expect(h.log).toEqual(['slots', 'slots built', 'load', 'play']);
}, 60_000);

it('starts the engine after a master chain build in flight has landed', async () => {
  vi.spyOn(mixerStore, 'scheduleWasmEffectRebuild').mockImplementation(() => undefined);
  vi.spyOn(mixerStore, 'rebuildWasmEffectsNow').mockResolvedValue(undefined);
  let finish = (): void => {};
  const createEffect = vi.spyOn(h, 'createEffect').mockImplementation(() => new Promise((_done, fail) => {
    finish = () => { h.log.push('chain built'); fail(new Error('test: no effect')); };
  }));
  const node = { connect() {}, disconnect() {} };
  const build = rebuildMasterEffects({
    masterEffectsInput: node, blepInput: node, masterEffectsNodes: [], masterEffectConfigs: new Map(), masterEffectAnalysers: new Map(),
    masterEffectsRebuildVersion: 0, _isPlaying: false, _notifyNoiseEffectsPlaying() {}, applyEffectParametersDiff() {}, updateBpmSyncedEffects: async () => {},
  } as unknown as MasterEffectsContext, [{ id: 'd', type: 'Distortion', category: 'tonejs', enabled: true, wet: 100, parameters: {} } as never]);
  build.catch(() => {});
  await vi.waitFor(() => expect(createEffect).toHaveBeenCalled(), { timeout: 20_000 });
  replayer = new TrackerReplayer();
  replayer.loadSong(makeSong());
  void replayer.play();
  await pause(1000);
  finish();
  await vi.waitFor(() => expect(h.log).toContain('play'), { timeout: 5000 });
  expect(h.log).toEqual(['chain built', 'load', 'play']);
}, 60_000);
