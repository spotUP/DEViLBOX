/**
 * Mute and solo of an Amiga Hybrid song from the mixer to the player: the mixer store, the engine registry, the song start,
 * the engine class, the real worklet and the real wasm. Only the browser's AudioWorkletNode between engine and worklet is a
 * stand-in. The expected sound comes from a second worklet that is given the mask by hand.
 *
 * A song's engine is made by its first Play, so a mute pressed before that had no engine to go to: the start played every
 * track until the mixer sent its mutes, some time after play().
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { songBuffer, startWorklet, stereoOutputs } from './workletHarness';

const context = vi.hoisted(() => ({
  sampleRate: 48000, state: 'running', currentTime: 0, destination: {},
  createGain: () => ({ connect() {}, disconnect() {}, gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} } }),
  createAnalyser: () => ({ fftSize: 2048, context: { state: 'running' }, getFloatTimeDomainData(b: Float32Array) { b.fill(0); }, connect() {}, disconnect() {} }),
}));
vi.mock('@/utils/audio-context', async (original) => ({ ...await original<object>(), getDevilboxAudioContext: () => context }));
vi.mock('../ToneEngine', () => {
  const engine = { getInstrument() {}, connectMeters() {}, stopNativeEngine() {}, getNativeEngineOutput: () => null, setChannelMute() {}, setMixerChannelVolume() {}, setMixerChannelPan() {}, applySongChannelMutesToChipSynths() {}, releaseAll() {}, setBPM() {} };
  return { getToneEngine: () => engine };
});
// The replayer's own way to the engine is set after play(); it needs a whole audio graph.
vi.mock('../TrackerReplayer', async (original) => ({ ...await original<object>(), getTrackerReplayer: () => ({ setChannelMuteMask() {}, getC64SIDEngine: () => null }) }));
vi.mock('../replayer/editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));

import { AmigaHybridEngine } from '../amigahybrid/AmigaHybridEngine';
import { PositionCallbacks } from '../wasm/PositionCallbacks';
import { muteRegistryReady, useMixerStore } from '@stores/useMixerStore';

const SONG = 'public/data/songs/amiga-hybrid/test-song.hyb', EFFECTS = 'public/data/songs/amiga-hybrid/test-song-effects.hyb';
const TRACKS = 5, ALL = 0xFFFFFFFF;

type Worklet = Awaited<ReturnType<typeof startWorklet>>;

function render(w: Worklet, blocks: number): Float32Array {
  const sound = new Float32Array(blocks * 256);
  for (let b = 0; b < blocks; b++) {
    const out = stereoOutputs(1);
    w.proc.process([], out);
    sound.set(out[0][0], b * 256);
    sound.set(out[0][1], b * 256 + 128);
  }
  return sound;
}
const same = (a: Float32Array, b: Float32Array): boolean => Buffer.from(a.buffer).equals(Buffer.from(b.buffer));
const level = (sound: Float32Array): number => Math.sqrt(sound.reduce((n, v) => n + v * v, 0) / sound.length);

/** A worklet that plays the song with a mask given by hand. */
async function reference(mask: number, path = SONG): Promise<Worklet> {
  const w = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  await w.send({ type: 'setMuteMask', mask });
  await w.send({ type: 'loadModule', moduleData: songBuffer(path) });
  return w;
}

let worklet: Worklet;
/** What the engine has posted reaches the worklet in order, as through a message port. */
let sent: Promise<unknown> = Promise.resolve();

/** Play as the replayer does it on a song whose engine does not exist yet. */
async function firstPlay(path = SONG): Promise<void> {
  worklet = await startWorklet('amiga-hybrid', 'AmigaHybrid');
  const engine = Object.create(AmigaHybridEngine.prototype) as AmigaHybridEngine;
  const port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage(message: { type: string }) {
      if (message.type === 'init') return; // the harness has done it
      sent = sent.then(async () => {
        const from = worklet.posted.length;
        await worklet.send(message);
        for (const data of worklet.posted.slice(from)) port.onmessage?.({ data });
      });
    },
  };
  vi.stubGlobal('AudioWorkletNode', class { port = port; connect(): void {} disconnect(): void {} });
  Object.assign(engine, { audioContext: context, output: { ...context.createGain(), context }, _disposed: false, _initPromise: Promise.resolve(), _positions: new PositionCallbacks() });
  (engine as unknown as { createNode(): void }).createNode();
  (AmigaHybridEngine as unknown as { instance: AmigaHybridEngine }).instance = engine;
  const song = {
    name: 'test-song', format: 'AmigaHybrid', patterns: [], instruments: [], songPositions: [0], songLength: 1, restartPosition: 0,
    numChannels: TRACKS, initialSpeed: 6, initialBPM: 125, linearPeriods: false, amigaHybridFileData: songBuffer(path),
  } as unknown as TrackerSong;
  const { startNativeEngines, clearRunningEngineKeys, playingEngineFor } = await import('../replayer/NativeEngineRouting');
  expect(playingEngineFor(song)).toBe('AmigaHybrid');
  clearRunningEngineKeys();
  await startNativeEngines(song, {} as never, false, false, new Set());
  await sent;
}

beforeAll(async () => { await muteRegistryReady; }, 120_000);
beforeEach(() => {
  (AmigaHybridEngine as unknown as { instance: AmigaHybridEngine | null }).instance = null;
  useMixerStore.getState().resetChannelStrips();
});
afterAll(() => {
  (AmigaHybridEngine as unknown as { instance: AmigaHybridEngine | null }).instance = null;
  vi.unstubAllGlobals();
});

describe('mute and solo of an Amiga Hybrid song', () => {
  it('a track muted before the first Play is silent from the first sample', async () => {
    useMixerStore.getState().setChannelMute(1, true);
    await firstPlay();
    const sound = render(worklet, 400);
    expect(level(sound)).toBeGreaterThan(0.005);
    expect(same(sound, render(await reference(ALL), 400)), 'track 2 is missing').toBe(false);
    expect(same(sound, render(await reference(~2), 400))).toBe(true);
  }, 120_000);

  it('a track soloed before the first Play is the only one from the first sample', async () => {
    useMixerStore.getState().setChannelSolo(2, true);
    await firstPlay();
    expect(same(render(worklet, 400), render(await reference(4), 400))).toBe(true);
  }, 120_000);

  it.each([SONG, EFFECTS])('%s: mute and solo while it plays take the other tracks out, and each comes back where it would have been', async (path) => {
    await firstPlay(path);
    const plain = await reference(ALL, path), store = useMixerStore.getState();
    render(worklet, 200);
    render(plain, 200);
    for (let track = 0; track < TRACKS; track++) {
      for (const [set, mask] of [[store.setChannelMute, ~(1 << track)], [store.setChannelSolo, 1 << track]] as const) {
        const byHand = async (m: number): Promise<void> => { await plain.send({ type: 'setMuteMask', mask: m }); };
        set(track, true);
        await sent;
        await byHand(mask);
        expect(same(render(worklet, 60), render(plain, 60)), `track ${track + 1}, mask ${mask}`).toBe(true);
        set(track, false);
        await sent;
        await byHand(ALL);
        expect(same(render(worklet, 60), render(plain, 60)), `track ${track + 1}, back from mask ${mask}`).toBe(true);
      }
    }
  }, 120_000);

  it('after a mute the song is sample for sample the one that never had it', async () => {
    const never = await reference(ALL), muted = await reference(ALL);
    render(never, 200);
    render(muted, 200);
    await muted.send({ type: 'setMuteMask', mask: 0 });
    expect(level(render(muted, 300).slice(20 * 256)), 'silence').toBeLessThan(level(render(never, 300).slice(20 * 256)) / 50);
    await muted.send({ type: 'setMuteMask', mask: ALL });
    // The block that was made under the mask is still heard to its end.
    const back = render(muted, 300).slice(20 * 256), would = render(never, 300).slice(20 * 256);
    expect(level(would)).toBeGreaterThan(0.005);
    expect(same(back, would)).toBe(true);
  }, 120_000);
});
