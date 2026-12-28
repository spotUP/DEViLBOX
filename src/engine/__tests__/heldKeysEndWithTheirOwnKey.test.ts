// @vitest-environment node
/**
 * Two and three keys held on PinkTrombone, V2, Monique, Amsynth, SunVox, Raffo, Calf Monosynth, SAM and V2 Speech: any key-off ended every key, or left
 * the older ones hanging, because the release reached the synth without its note. Both ToneEngine key-offs drive the
 * real synth class, its real worklet and the shipped wasm. HELD_REPORT=1 prints what sounds after each key-off.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const param = () => ({ value: 1, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => ({ gain: param(), connect() {}, disconnect() {} });
const sources = vi.hoisted(() => [] as Array<{ playing: boolean }>);
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({
    currentTime: 0, sampleRate: 48000, state: 'running', createGain: node,
    createBuffer: (_c: number, length: number) => ({ length, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const s = { playing: false, playbackRate: param(), connect() {}, disconnect() {}, start() { s.playing = true; }, stop() { s.playing = false; } };
      sources.push(s);
      return s;
    },
  }),
}));
/** The page side stays unloaded: the test connects each synth to its worklet itself. */
vi.mock('@engine/audio/loadOnce', () => ({
  addWorkletModuleOnce: () => new Promise(() => {}), fetchFile: () => new Promise(() => {}), singleLoad: () => () => new Promise(() => {}),
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => ({ ...(await orig<object>()), loadWASMAssets: () => new Promise(() => {}) }));

import { ROOT, inlineWorkletImports } from './workletHarness';
import '@/engine/registry/sdk/misc';
import { AMSynthSynth } from '@/engine/amsynth/AMSynthSynth';
import { preprocessEmscriptenJS } from '@/engine/mame/mame-wasm-loader';
import { DEFAULT_MONIQUE, MoniqueSynthEngine } from '@/engine/monique/MoniqueSynth';
import { PinkTromboneSynth } from '@/engine/pinktrombone/PinkTromboneSynth';
import { CalfMonoSynthImpl } from '@/engine/calf-mono/CalfMonoSynth';
import { RaffoSynthEngine } from '@/engine/raffo/RaffoSynth';
import { SAMSynth } from '@/engine/sam/SAMSynth';
import { SunVoxEngine } from '@/engine/sunvox/SunVoxEngine';
import { SunVoxSynth } from '@/engine/sunvox/SunVoxSynth';
import { ToneEngine } from '@/engine/ToneEngine';
import { v2ConfigToBytes, DEFAULT_V2_INSTRUMENT } from '@/types/v2Instrument';
import { V2SpeechSynth } from '@/engine/v2/V2SpeechSynth';
import { V2Synth } from '@/engine/v2/V2Synth';
import { DEFAULT_SAM } from '@/types/instrument';

const RATE = 48000;
const FRAMES = 128;
const g = globalThis as Record<string, unknown>;
afterEach(() => { delete g.currentTime; delete g.sampleRate; vi.useRealTimers(); vi.restoreAllMocks(); });

type Message = Record<string, unknown>;
interface Port { postMessage(data: Message): void; addEventListener(): void; removeEventListener(): void }
interface Playable { triggerAttack(note: string, time?: number, velocity?: number): unknown }
interface Proc {
  port: { postMessage(m: Message): void; onmessage(e: { data: Message }): unknown };
  process(i: unknown[], o: Float32Array[][], p: object): boolean;
}
type Ask = (message: Message, answer: string) => Promise<Message>;
interface Rig { folder: string; files: string; started?: string; connect(port: Port, ask: Ask): Playable | Promise<Playable> }
const bare = <T extends object>(cls: { prototype: T }, fields: object): T => Object.assign(Object.create(cls.prototype) as T, fields);

const RIGS: Record<string, Rig> = {
  PinkTrombone: {
    folder: 'pinktrombone', files: 'pinktrombone/PinkTrombone',
    connect: (port) => bare(PinkTromboneSynth, { start: { isDone: true }, _workletNode: { port }, _config: { tenseness: 0.6 } }),
  },
  V2: {
    folder: '.', files: 'v2/V2Synth', started: 'initialized',
    connect: (port) => {
      port.postMessage({ type: 'loadPatch', channel: 0, patchData: v2ConfigToBytes({ ...DEFAULT_V2_INSTRUMENT, voice: { ...DEFAULT_V2_INSTRUMENT.voice, maxPoly: 4 } }) });
      port.postMessage({ type: 'controlChange', channel: 0, cc: 7, value: 127 });
      return bare(V2Synth, { _initialized: true, _channel: 0, _activeNotes: new Map(), _pendingNotes: [], _worklet: { port } });
    },
  },
  Monique: {
    folder: 'monique', files: 'monique/Monique', started: 'ready',
    connect: (port) => {
      const synth = new MoniqueSynthEngine();
      Object.assign(synth, { _worklet: { port }, isInitialized: true });
      synth.applyConfig({ ...DEFAULT_MONIQUE });
      return synth;
    },
  },
  Amsynth: {
    folder: 'amsynth', files: 'amsynth/Amsynth', started: 'ready',
    connect: (port) => Object.assign(new AMSynthSynth(), { _worklet: { port }, isInitialized: true }),
  },
  RaffoSynth: {
    folder: 'raffo', files: 'raffo/RaffoSynth', started: 'ready',
    connect: (port) => Object.assign(new RaffoSynthEngine(), { _worklet: { port }, isInitialized: true }),
  },
  CalfMono: {
    folder: 'calf-mono', files: 'calf-mono/CalfMonoSynth', started: 'ready',
    connect: (port) => Object.assign(new CalfMonoSynthImpl(), { node: { port }, ready: true }),
  },
  SunVoxSynth: {
    folder: 'sunvox', files: 'sunvox/SunVox', started: 'ready',
    connect: async (port, ask) => {
      const handle = (await ask({ type: 'create', sampleRate: RATE }, 'handle')).handle;
      const moduleId = (await ask({ type: 'newModule', handle, moduleType: 'Analog generator' }, 'moduleCreated')).moduleId;
      await ask({ type: 'connectModules', handle, sourceId: moduleId, destId: 0 }, 'modulesConnected');
      const engine = bare(SunVoxEngine, { workletNode: { port } });
      return bare(SunVoxSynth, { engine, _handle: handle, _moduleId: moduleId, _disposed: false });
    },
  },
};

async function start(id: string) {
  const rig = RIGS[id];
  let seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 48271 % 2147483647) / 2147483647); // breath noise, the same every run
  vi.spyOn(Date, 'now').mockReturnValue(1); // PinkTrombone seeds its pitch drift from the clock
  let frame = 0;
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  let Processor!: new () => Proc;
  const stem = id === 'V2' ? 'V2Synth' : rig.files;
  new Function('AudioWorkletProcessor', 'registerProcessor', inlineWorkletImports(readFileSync(resolve(ROOT, `public/${stem}.worklet.js`), 'utf8'), rig.folder))(
    class { port = { postMessage: () => {}, onmessage: null }; }, (_n: string, cls: typeof Processor) => { Processor = cls; });
  const proc = new Processor();
  const posted: Message[] = [];
  proc.port.postMessage = (m) => { posted.push(m); };
  const answered = async (type: string) => {
    for (let i = 0; i < 1000 && !posted.some((m) => m.type === type || m.type === 'error'); i++) await new Promise((r) => setTimeout(r, 10));
    expect(posted.filter((m) => m.type === 'error')).toEqual([]);
    return posted.find((m) => m.type === type)!;
  };
  if (rig.started) {
    // The glue must take its worklet path, not the node one
    const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
    Object.defineProperty(process, 'versions', { ...versions, value: {} });
    try {
      const wasm = readFileSync(resolve(ROOT, `public/${rig.files}.wasm`));
      proc.port.onmessage({ data: {
        type: 'init', sampleRate: RATE, wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength),
        jsCode: preprocessEmscriptenJS(readFileSync(resolve(ROOT, `public/${rig.files}.js`), 'utf8'), '/'),
      } });
      await answered(rig.started);
    } finally { Object.defineProperty(process, 'versions', versions); }
  }
  const port: Port = { postMessage: (data) => { void proc.port.onmessage({ data }); }, addEventListener: () => {}, removeEventListener: () => {} };
  const synth = await rig.connect(port, (message, answer) => { port.postMessage(message); return answered(answer); });
  const render = (seconds: number) => {
    const blocks = Math.round(seconds * RATE / FRAMES);
    const out = new Float32Array(blocks * FRAMES);
    for (let b = 0; b < blocks; b++, frame += FRAMES) proc.process([], [[out.subarray(b * FRAMES, (b + 1) * FRAMES), new Float32Array(FRAMES)]], {});
    return out;
  };
  render(0.1);
  return { synth, port, render, now: () => frame / RATE };
}

/** ToneEngine's two key-offs: `releaseNote` with Polyphonic off, `triggerNoteRelease` with it on, MIDI and the replayer. */
function keyOffs(type: string, synth: unknown, now: () => number) {
  const engine = Object.assign(Object.create(ToneEngine.prototype) as object, {
    getInstrumentKey: () => 1, instrumentSynthTypes: new Map([[1, type]]), instruments: new Map([[1, synth]]), getInstrument: () => synth,
    getSafeTime: now, retryingAttack: new Map(),
  }) as unknown as ToneEngine;
  return {
    'Polyphonic off': (note: string) => engine.releaseNote(1, note),
    'Polyphonic on': (note: string) => engine.triggerNoteRelease(1, note, 0, { id: 1, synthType: type } as never),
  };
}
const PATHS = ['Polyphonic off', 'Polyphonic on'] as const;

const FREQ: Record<string, number> = { C4: 261.63, E4: 329.63, 'F#4': 369.99 };
const KEYS = Object.keys(FREQ);
const ORDERS = [[0, 1], [1, 0], [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].map((o) => o.map((i) => KEYS[i]));

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
function level(x: Float32Array, freq: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * (1 - Math.cos(2 * Math.PI * i / x.length)), w = 2 * Math.PI * freq / RATE * i;
    re += v * Math.cos(w); im += v * Math.sin(w);
  }
  return Math.hypot(re, im) / x.length;
}
const WOBBLE = [0.99, 0.995, 1, 1.005, 1.01];
/** PinkTrombone's pitch drifts up to 6 percent: a higher harmonic of C4 can reach F#5, so only the key's own pitch counts. */
const DRIFT = Array.from({ length: 21 }, (_, i) => 0.95 + i * 0.005);
/** The other synths may sound octaves away from their key. */
const keyLevel = (x: Float32Array, key: string, id = '') =>
  Math.max(...(id === 'PinkTrombone' ? [1] : [0.25, 0.5, 1, 2]).flatMap((octave) => (id === 'PinkTrombone' ? DRIFT : WOBBLE).map((wobble) => level(x, FREQ[key] * octave * wobble))));

/** These have one voice: the original goes back to the newest key still down. The others sound every held key. */
const MONO = ['Monique', 'RaffoSynth', 'CalfMono'];

describe.each(Object.keys(RIGS))('%s', (id) => {
  it.each(PATHS)('each key ends with its own key-off, in every order (%s)', async (path) => {
    for (const order of ORDERS) {
      const { synth, render, now } = await start(id);
      const release = keyOffs(id, synth, now)[path];
      const pressed = [...order].sort((a, b) => FREQ[a] - FREQ[b]);
      const alone: Record<string, number> = {};
      for (const key of pressed) {
        synth.triggerAttack(key, now(), 0.8);
        render(0.8);
        const sound = render(0.5);
        alone[key] = keyLevel(sound, key, id);
      }
      const loud = rms(render(0.4));
      expect(loud, 'sounds').toBeGreaterThan(1e-4);
      const loudest = Math.max(...Object.values(alone));
      const held = [...pressed];
      for (const key of order) {
        release(key);
        held.splice(held.indexOf(key), 1);
        render(1.5);
        const sound = render(0.5);
        const levels = Object.fromEntries(pressed.map((k) => [k, keyLevel(sound, k, id) / alone[k]]));
        const what = `${path}: ${order.join(' ')} up, after ${key}, held [${held}], rms ${(rms(sound) / loud).toFixed(4)}, ${Object.entries(levels).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' ')}, over ${pressed.filter((k) => !held.includes(k)).map((k) => (levels[k] * alone[k] / loudest).toFixed(3)).join(' ')}`;
        if (process.env.HELD_REPORT) console.log(`[held] ${id} ${what}`);
        const sounding = MONO.includes(id) ? held.slice(-1) : held;
        for (const k of pressed) {
          if (sounding.includes(k)) expect.soft(levels[k], `${what}: ${k} sounds`).toBeGreaterThan(0.2);
          else expect.soft(levels[k] * alone[k] / loudest, `${what}: ${k} is over`).toBeLessThan(0.25);
        }
      }
      render(4);
      expect.soft(rms(render(0.2)) / loud, `${path}: ${order} silent at the end`).toBeLessThan(0.002);
    }
  }, 300000);
});

it('Monique: two keys let go under the sustain pedal sound until the pedal is up', async () => {
  const { synth, port, render, now } = await start('Monique');
  (synth as MoniqueSynthEngine).midiController(64, 127);
  for (const key of ['C4', 'E4']) { synth.triggerAttack(key, now(), 0.8); render(0.2); }
  const release = keyOffs('Monique', synth, now)['Polyphonic off'];
  release('E4');
  release('C4');
  render(1.5);
  const sound = render(0.5);
  expect(rms(sound)).toBeGreaterThan(1e-4);
  expect(keyLevel(sound, 'E4')).toBeGreaterThan(keyLevel(sound, 'C4'));
  port.postMessage({ type: 'sustain', down: false });
  render(3);
  expect(rms(render(0.2)) / rms(sound)).toBeLessThan(0.002);
});

const SINGERS = { Sam: () => new SAMSynth({ ...DEFAULT_SAM, singmode: true }), V2Speech: () => new V2SpeechSynth({ singMode: true }) };
describe.each(['Sam', 'V2Speech'] as const)('%s singing', (id) => {
  it.each(PATHS)('sings until its newest key is up, and a key pressed in the fade keeps sounding (%s)', async (path) => {
    sources.length = 0;
    const synth = SINGERS[id]();
    await vi.waitFor(() => expect((synth as unknown as { _buffer: unknown })._buffer).toBeTruthy());
    vi.useFakeTimers();
    const release = keyOffs(id, synth, () => 0)[path];
    const sings = () => sources.some((s) => s.playing);
    for (const order of ORDERS) {
      const pressed = [...order].sort((a, b) => FREQ[a] - FREQ[b]);
      for (const key of pressed) synth.triggerAttack(key, 0, 1);
      let newestDown = true;
      for (const key of order) {
        release(key);
        vi.advanceTimersByTime(200);
        if (key === pressed.at(-1)) newestDown = false;
        expect.soft(sings(), `${order.join(' ')} up, after ${key}`).toBe(newestDown);
      }
    }
    synth.triggerAttack('C4', 0, 1);
    release('C4');
    synth.triggerAttack('E4', 0, 1);
    vi.advanceTimersByTime(200);
    expect.soft(sings(), 'the next key').toBe(true);
    release('E4');
    vi.advanceTimersByTime(200);
    expect(sings()).toBe(false);
  });
});
