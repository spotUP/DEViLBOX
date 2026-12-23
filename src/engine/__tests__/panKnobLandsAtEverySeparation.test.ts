/**
 * Owner 2026-12-23: "the pan knobs dont work together with our stereo separation settings". Separation narrows the
 * song's own panning; a pan the user sets lands where the knob shows, and at centre the song sounds as it always did.
 * Real mixer store, ToneEngine graph and slot manager, rendered offline. The native channels are the real players'
 * own channel outputs: libopenmpt (MOD), nuade (Speedy System) and Furnace (Game Boy).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InputNode } from 'tone';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { loadSharedWorkletScripts, songBuffer, startWorklet, stereoOutputs, type WorkletProc } from './workletHarness';

const SR = 48000;
type Stereo = [Float32Array, Float32Array];
type Level = { left: number; right: number };

let Tone: typeof import('tone');
let toneEngine: typeof import('../ToneEngine');
let routed: typeof import('../tone/ChannelRoutedEffects');
let mixer: typeof import('@/stores/useMixerStore');
let filters: typeof import('../ChannelFilterManager');
let inserts: typeof import('../ChannelEffectsManager');
const audio: Record<string, Stereo> = {};

/** Channel 1 of a song, from the isolation output of its real player: the loudest 0.4 s of the first 8 s. */
function channelOne(process: (out: Float32Array[][]) => void, outputs: number): Stereo {
  const quanta = SR * 8 / 128;
  const all: Stereo = [new Float32Array(quanta * 128), new Float32Array(quanta * 128)];
  for (let q = 0; q < quanta; q++) {
    const out = stereoOutputs(outputs);
    process(out);
    all.forEach((side, i) => side.set(out[1][i], q * 128));
  }
  const window = SR * 0.4;
  let best = 0, loudest = -1;
  for (let at = 0; at + window <= all[0].length; at += window) {
    const e = rms(all[0].subarray(at, at + window)) + rms(all[1].subarray(at, at + window));
    if (e > loudest) { loudest = e; best = at; }
  }
  expect(loudest).toBeGreaterThan(0.001);
  return [all[0].slice(best, best + window), all[1].slice(best, best + window)];
}

function rms(a: Float32Array): number { return Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length); }

async function openmptChannel(): Promise<Stereo> {
  type Proc = { handleMessage_(m: { data: object }): void; process(i: unknown[], o: Float32Array[][], p: object): boolean };
  let Ctor!: new (o: object) => Proc;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: typeof Ctor) => { Ctor = c; };
  g.sampleRate = SR;
  g.currentTime = 0;
  const path: string = '../../../public/chiptune3/chiptune3.worklet.js';
  await import(/* @vite-ignore */ path);
  for (let i = 0; i < 100 && !g.__libopenmpt; i++) await new Promise((r) => setTimeout(r, 100));
  const p = new Ctor({});
  p.handleMessage_({ data: { cmd: 'play', val: songBuffer('src/__tests__/fixtures/micro15-goto80.mod') } });
  p.handleMessage_({ data: { cmd: 'addIsolation', val: { slotIndex: 0, channelMask: 1 } } });
  return channelOne((o) => { p.process([], o, {}); }, 5);
}

async function nuadeChannel(): Promise<Stereo> {
  const w = await startWorklet('nuade', 'Nuade');
  await w.send({ type: 'loadModule', bytes: songBuffer('public/data/songs/speedy-system/pauker_rap_2.ss'), playerId: 'speedysystem', fileName: 'pauker_rap_2.ss', subsong: undefined, companions: [] });
  await w.send({ type: 'play' });
  await w.send({ type: 'addIsolation', slotIndex: 0, channelMask: 1 });
  return channelOne((o) => { w.proc.process([], o); }, 5);
}

async function furnaceChannel(): Promise<Stereo> {
  const { installFurnaceFileOpsWasm } = await import('@/lib/import/__tests__/furnaceFileOpsWasmHarness');
  const { parseFurnaceFile } = await import('@/lib/import/parsers/FurnaceToSong');
  const { FurnaceDispatchEngine } = await import('../furnace-dispatch/FurnaceDispatchEngine');
  installFurnaceFileOpsWasm();
  const path = 'public/data/songs/deflemask/DevEd/7_grand_cop.dmf';
  const song = await parseFurnaceFile(songBuffer(path), '7_grand_cop.dmf');
  const w = await startWorklet('furnace-dispatch', 'FurnaceDispatch');
  const engine = FurnaceDispatchEngine.getInstance();
  const context = { currentTime: 0, sampleRate: SR };
  (FurnaceDispatchEngine as unknown as { cache: { loadedContexts: Set<object> } }).cache.loadedContexts.add(context);
  (w.proc as WorkletProc & { port: { postMessage(m: object): void } }).port.postMessage = (m) =>
    (engine as unknown as { handleWorkletMessage(m: object): void }).handleWorkletMessage(m);
  Object.assign(engine, {
    initialized: true, chips: new Map(), _chipCreatedPromises: new Map(), _nativeCtx: context,
    workletNode: { context, connect() {}, disconnect() {}, numberOfOutputs: 37, port: { onmessage: null, postMessage: (m: object) => { void w.send(m); } } },
  });
  await engine.startWithCoordinator({ dispatchEnginePosition() {} } as never, {
    song, synthBus: null, isStillCurrent: () => true, initialSongPos: 0, initialPattPos: 0 } as never);
  await new Promise((r) => setTimeout(r, 150));
  await w.send({ type: 'addIsolation', slotIndex: 0, channelMask: 1 });
  const out = channelOne((o) => { w.proc.process([], o); }, 37);
  Object.assign(engine, { initialized: false, workletNode: null });
  return out;
}

beforeAll(async () => {
  loadSharedWorkletScripts();
  audio.mod = await openmptChannel();
  audio.nuade = await nuadeChannel();
  audio.furnace = await furnaceChannel();
  // A synth channel of a .dbx song plays a Tone.js voice: one mono wave.
  const tone = Float32Array.from({ length: SR * 0.4 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 1000 * i) / SR));
  audio.synth = [tone, tone];
  audio.hardLeft = [tone, new Float32Array(tone.length)];
  installRealWebAudio();
  Tone = await import('tone');
  toneEngine = await import('../ToneEngine');
  routed = await import('../tone/ChannelRoutedEffects');
  mixer = await import('@/stores/useMixerStore');
  filters = await import('../ChannelFilterManager');
  inserts = await import('../ChannelEffectsManager');
}, 120000);

afterEach(() => { vi.restoreAllMocks(); });

interface Case { source: string; native: boolean; separation: number; pan?: number; group?: number; recentre?: boolean }

/** Left and right level of channel 1 where the song meets the master effects. */
async function level({ source, native, separation, pan = 0, group, recentre }: Case): Promise<Level> {
  filters.getChannelFilterManager().disposeAll();
  inserts.getChannelEffectsManager().disposeAll();
  routed.disposeChannelRoutedEffectsManager();
  mixer.useMixerStore.setState(mixer.useMixerStore.getState().getInitialState());
  const engine = toneEngine.getToneEngine();
  const offline = engine.nativeContext as unknown as OfflineAudioContext; // the test context: one second, no device
  engine.exportTap.disconnect(); // only the tap below reaches the destination
  engine.setMasterStereoSeparation(separation);
  Tone.connect(engine.masterChainInput, offline.destination as unknown as InputNode);
  const [left, right] = audio[source];
  const start = (to: AudioNode | InputNode): void => {
    const buffer = offline.createBuffer(left === right ? 1 : 2, left.length, SR);
    buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
    if (left !== right) buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1);
    const s = offline.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    Tone.connect(s as unknown as InputNode & AudioNode, to as InputNode);
    s.start(0);
  };
  let slot: AudioNode | null = null;
  if (native) {
    const worklet = {
      connect: (to: AudioNode, output: number) => { if (output === 1) slot = to; },
      disconnect: (to: AudioNode) => { if (slot === to) slot = null; },
    };
    routed.setPlayingIsolationEngine({
      addIsolation() {}, removeIsolation() {}, isAvailable: () => true,
      getWorkletNode: () => worklet as unknown as AudioWorkletNode, getAudioContext: () => offline as unknown as AudioContext,
    });
  } else routed.setPlayingIsolationEngine(null);
  const store = mixer.useMixerStore.getState();
  if (group !== undefined) {
    mixer.useMixerStore.setState((s) => ({
      groups: [{ id: 1, name: 'Group 1', volume: 1, pan: group, muted: false, soloed: false, insertEffects: [] }] as never,
      channels: s.channels.map((c, i) => (i === 0 ? { ...c, outputGroup: 1 } : c)),
    }));
    engine.applyMixerRouting(mixer.useMixerStore.getState());
  }
  if (recentre) store.setChannelPan(0, -1);
  if (pan !== 0 || recentre) store.setChannelPan(0, pan);
  await new Promise((r) => setTimeout(r, 40)); // the store writes in the next frame
  await mixer.rebuildWasmEffectsNow();
  start(native ? slot ?? engine.nativeInput : engine.getChannelOutput(0));
  const out = await offline.startRendering();
  const tail = (ch: number): number => rms(out.getChannelData(ch).slice(-SR * 0.4));
  const got = { left: tail(0), right: tail(1) };
  routed.setPlayingIsolationEngine(null);
  engine.dispose();
  return got;
}

/** The level the separation alone gives the channel. */
function separated(source: string, percent: number): Level {
  const f = percent / 100, [l, r] = audio[source];
  return { left: rms(l.map((v, i) => ((1 + f) * v + (1 - f) * r[i]) / 2)), right: rms(r.map((v, i) => ((1 + f) * v + (1 - f) * l[i]) / 2)) };
}
const near = (got: number, want: number): void => { expect(Math.abs(got - want)).toBeLessThan(0.02 * Math.max(want, 0.01) + 1e-4); };

const SOURCES = [['mod', true], ['nuade', true], ['furnace', true], ['synth', false], ['hardLeft', false]] as const;

describe('a pan knob and the stereo separation', () => {
  it.each(SOURCES)('%s: the channel lands where the knob shows at separation 0, 20 and 100, and is untouched at centre', async (source, native) => {
    const rows: Record<string, string> = {};
    const got = new Map<string, Level>();
    for (const separation of [0, 20, 100]) for (const pan of [-1, 0, 1]) {
      const l = await level({ source, native, separation, pan });
      got.set(`${separation} ${pan}`, l);
      rows[`${source} separation ${separation} pan ${pan * 100}`] = `${l.left.toFixed(4)} ${l.right.toFixed(4)}`;
    }
    process.stdout.write(`${JSON.stringify(rows, null, 1)}\n`);
    for (const separation of [0, 20, 100]) {
      const want = separated(source, separation), loud = Math.max(want.left, want.right);
      const [l, c, r] = [-1, 0, 1].map((pan) => got.get(`${separation} ${pan}`)!);
      near(c.left, want.left);
      near(c.right, want.right);
      expect(l.right).toBeLessThan(0.01 * loud);
      expect(l.left).toBeGreaterThan(0.9 * loud);
      expect(r.left).toBeLessThan(0.01 * loud);
      expect(r.right).toBeGreaterThan(0.9 * loud);
    }
  }, 120000);

  it.each([['hardLeft', false], ['mod', true]] as const)('%s: a knob brought back to the centre gives the song its own sound again', async (source, native) => {
    const want = separated(source, 20), l = await level({ source, native, separation: 20, recentre: true });
    near(l.left, want.left);
    near(l.right, want.right);
  }, 60000);

  it.each([['hardLeft', false], ['mod', true]] as const)('%s in a group: the channel pan and the group pan both land, and a centred group is untouched', async (source, native) => {
    const want = separated(source, 20), loud = Math.max(want.left, want.right);
    const plain = await level({ source, native, separation: 20, group: 0 });
    near(plain.left, want.left);
    near(plain.right, want.right);
    for (const c of [{ group: 0, pan: 1 }, { group: 1 }, { group: 1, pan: 1 }]) {
      const l = await level({ source, native, separation: 20, ...c });
      expect(l.left).toBeLessThan(0.01 * loud);
      expect(l.right).toBeGreaterThan(0.9 * loud);
    }
  }, 60000);
});
