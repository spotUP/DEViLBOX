/**
 * usPlayer in software played to an AudioContext of its own: no volume, effects, recorder, meters,
 * Speed knob, playhead time or forced chip model (USPLAYER-WIRING, 2026-12-25). The real vendored
 * player runs here, on its main-thread path (no Worker in Node), into a fake AudioContext.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@stores/useNotificationStore', () => ({ notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('/usbsid-player/usplayer-adapter.js', () => import('../../../../public/usbsid-player/usplayer-adapter.js' as string));
vi.mock('/usbsid-player/usplayer-audio.js', () => import('../../../../public/usbsid-player/usplayer-audio.js' as string));

import { C64SIDEngine } from '../../C64SIDEngine';
import { USPlayerEngine, type USPlayerEngineConfig } from '../engines/USPlayerEngine';

const RATE = 48000;
const sid = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/hubbard-commando.sid')));
const playerDir = resolve(__dirname, '../../../../public/usbsid-player');
type PlayerFactory = (options: { locateFile: (name: string) => string }) => Promise<unknown>;

beforeAll(async () => {
  const url = pathToFileURL(resolve(playerDir, 'usbsid.esm.js')).href;
  const { default: factory } = (await import(/* @vite-ignore */ url)) as { default: PlayerFactory };
  (window as unknown as { USBSIDPlayer: PlayerFactory }).USBSIDPlayer = () => factory({ locateFile: (name) => resolve(playerDir, name) });
});

/** The audio thread's side of their ring: counts what arrives and asks for more. */
class FakeWorkletNode {
  static all: FakeWorkletNode[] = [];
  frames = 0;
  peak = 0;
  messages: unknown[] = [];
  outputs: unknown[] = [];
  context: unknown;
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: unknown) => {
      if (!(m instanceof Int16Array)) { this.messages.push(m); return; }
      this.frames += m.length;
      for (const x of m) this.peak = Math.max(this.peak, Math.abs(x));
    },
  };
  constructor(context: unknown) { this.context = context; FakeWorkletNode.all.push(this); }
  connect(to: unknown) { this.outputs.push(to); }
  disconnect() { this.outputs = []; }
  /** Play until `frames` more have arrived. */
  pull(frames: number) {
    const until = this.frames + frames;
    for (let i = 0; i < 2000 && this.frames < until; i++) this.port.onmessage?.({ data: { queued: 0, received: this.frames, starved: 0 } });
  }
}

const gainNode = () => {
  const node = { gain: { value: 1 }, outputs: [] as unknown[], connect: (to: unknown) => { node.outputs.push(to); }, disconnect: () => { node.outputs = []; } };
  return node;
};
const fakeContext = () => ({
  sampleRate: RATE, currentTime: 0, state: 'running', destination: { name: 'destination' },
  audioWorklet: { addModule: vi.fn(async () => {}) }, createGain: gainNode, close: vi.fn(async () => {}), resume: async () => {},
});

let context: ReturnType<typeof fakeContext>;
let master: ReturnType<typeof gainNode>;
let ownContexts = 0;
const songs: C64SIDEngine[] = [];

/** A song on usPlayer in software, as C64SIDEngine.init leaves it. */
async function song(config: Partial<USPlayerEngineConfig> = {}, before?: (s: C64SIDEngine) => void, tune = sid) {
  const backend = new USPlayerEngine(tune, { mode: 'off', chipModel: '6581', clockSpeed: 985248, ...config });
  await backend.init(null);
  const engine = new C64SIDEngine(tune);
  before?.(engine);
  Object.assign(engine, { engine: backend, engineType: 'usplayer', audioContext: context, gainNode: master });
  songs.push(engine);
  await engine.play();
  return { engine, backend, node: FakeWorkletNode.all.at(-1)! };
}

beforeEach(() => {
  FakeWorkletNode.all = [];
  ownContexts = 0;
  context = fakeContext();
  master = gainNode();
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  vi.stubGlobal('AudioContext', function OwnContext() { ownContexts++; return fakeContext(); });
  const blobs = new Map<string, Blob>();
  URL.createObjectURL = (b) => { const url = `blob:${blobs.size}`; blobs.set(url, b as Blob); return url; };
  URL.revokeObjectURL = () => {};
  vi.stubGlobal('fetch', async (url: string) => ({ ok: true, arrayBuffer: () => new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsArrayBuffer(blobs.get(url)!);
  }) }));
});

afterEach(async () => {
  for (const s of songs.splice(0)) (Reflect.get(s, 'engine') as USPlayerEngine | null)?.dispose();
  await new Promise((r) => setTimeout(r, 20));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('usPlayer in software', () => {
  it('sounds in our master chain, opens no AudioContext, and leaves ours open when the song ends', async () => {
    const { backend, node } = await song();
    expect(ownContexts).toBe(0);
    expect(node.context).toBe(context);
    expect((node.outputs[0] as ReturnType<typeof gainNode>).outputs).toEqual([master]);
    node.pull(RATE);
    expect(node.peak).toBeGreaterThan(1000);

    backend.dispose();
    await new Promise((r) => setTimeout(r, 20));
    expect(context.close).not.toHaveBeenCalled();
    expect(node.messages).toContainEqual({ type: 'dispose' });
    expect(node.outputs).toEqual([]);
  });

  it('plays the next song on the same context: the processor is registered once', async () => {
    const first = await song();
    first.backend.dispose();
    const second = await song();
    second.node.pull(RATE);
    expect(second.node.peak).toBeGreaterThan(1000);
    expect(context.audioWorklet.addModule).toHaveBeenCalledTimes(1);
  });

  it('tells the time, and the Speed knob moves the tune through the same second of sound faster', async () => {
    const { engine, node } = await song();
    const secondsOfTune = () => { const from = engine.getCurrentTime(); node.pull(RATE); return engine.getCurrentTime() - from; };
    node.pull(RATE / 2);
    expect(secondsOfTune()).toBeCloseTo(1, 0);
    engine.setSongSpeed(2);
    node.pull(RATE / 2);
    expect(engine.getSongSpeed()).toBe(2);
    const fast = secondsOfTune();
    expect(fast).toBeGreaterThan(1.8);
    expect(fast).toBeLessThan(2.2);
  });

  it('starts at the speed saved with the song', async () => {
    const { engine, node } = await song({}, (s) => s.setSongSpeed(0.5));
    node.pull(RATE / 2);
    const from = engine.getCurrentTime();
    node.pull(RATE * 2);
    const slow = engine.getCurrentTime() - from;
    expect(slow).toBeGreaterThan(0.9);
    expect(slow).toBeLessThan(1.1);
  });

  it('plays the chip model forced in SID Settings, also when it changes while playing', async () => {
    const log = vi.spyOn(console, 'log');
    const models = () => log.mock.calls.map((c) => /software audio.* (6581|8580),/.exec(c.join(' '))?.[1]).filter(Boolean);
    const { backend } = await song(); // Commando's header says 6581
    expect(models()).toEqual(['6581']);
    backend.setChipModel('6581'); // no change, no restart
    backend.setChipModel('8580');
    await vi.waitFor(() => expect(models()).toEqual(['6581', '8580']));
    await song({ chipModel: '8580', forceChipModel: '8580' });
    expect(models()).toEqual(['6581', '8580', '8580']);
  });

  it('plays a version 1 file on the forced model too: its header has no field for one', async () => {
    const log = vi.spyOn(console, 'log');
    const v1 = new Uint8Array(sid.length - 6);
    v1.set(sid.subarray(0, 0x76));
    v1.set(sid.subarray(0x7c), 0x76);
    v1[5] = 1;
    v1[7] = 0x76;
    const { node } = await song({ chipModel: '8580', forceChipModel: '8580' }, undefined, v1);
    expect(log.mock.calls.map((c) => c.join(' ')).join('\n')).toMatch(/software audio.* 8580,/);
    node.pull(RATE);
    expect(node.peak).toBeGreaterThan(1000);
  });

  it('plays at the clock forced in SID Settings', async () => {
    const hz = (b: USPlayerEngine) => (Reflect.get(b, 'adapter') as { _player: { refreshHz(): number } })._player.refreshHz();
    expect(hz((await song()).backend)).toBeCloseTo(50.1, 0);
    expect(hz((await song({ forceClock: 'NTSC' })).backend)).toBeCloseTo(59.8, 0);
  });

  it('goes to a clicked position, ahead and back, and sounds there', async () => {
    const { engine, backend, node } = await song();
    node.pull(RATE / 2);
    const done = () => Reflect.get(backend, 'seeking') as Promise<void>;
    for (const target of [30, 5]) {
      expect(engine.seek(target)).toBe(true);
      await done();
      const now = FakeWorkletNode.all.at(-1)!;
      expect(engine.getCurrentTime()).toBeGreaterThan(target - 0.1);
      expect(engine.getCurrentTime()).toBeLessThan(target + 1);
      now.peak = 0;
      now.pull(RATE);
      expect(now.peak).toBeGreaterThan(1000);
      expect(((now.outputs[0] as ReturnType<typeof gainNode>).gain).value).toBe(1);
    }
  }, 30000);

  it('stops a running seek when the song pauses', async () => {
    const { engine, backend, node } = await song();
    node.pull(RATE / 2);
    engine.seek(300);
    await new Promise((r) => setTimeout(r, 30));
    backend.pause();
    await (Reflect.get(backend, 'seeking') as Promise<void>);
    expect(engine.getCurrentTime()).toBeLessThan(200);
    backend.resume();
    node.peak = 0;
    node.pull(RATE);
    expect(node.peak).toBeGreaterThan(1000);
  }, 30000);

  it('tells Auto Dub what each voice plays', async () => {
    const { engine, node } = await song();
    node.pull(RATE);
    expect(engine.getVoiceState(0)?.frequency).toBeGreaterThan(0);
  });

  it('moves the channel meters and scopes with each voice', async () => {
    const { engine, backend } = await song();
    const reportAt = vi.spyOn(Reflect.get(engine, 'meterFeed') as { reportAt: (levels: number[]) => void }, 'reportAt');
    // What their worker reports: voice 1 at half scale, voice 2 at a quarter, voice 3 silent.
    const frames = new Int16Array(3 * 4800);
    for (let f = 0; f < 4800; f++) { frames[f * 3] = f & 64 ? 16384 : -16384; frames[f * 3 + 1] = f & 64 ? 8192 : -8192; }
    const adapter = Reflect.get(backend, 'adapter') as Record<string, unknown> & { _scopeAppend(d: Int16Array, v: number, due: number): void };
    adapter._worker = { postMessage() {}, terminate() {} };
    adapter._snap = { playing: true, playtimeMs: 0 };
    adapter._scopeAppend(frames, 3, performance.now());
    await vi.waitFor(() => expect(reportAt).toHaveBeenCalled());
    const levels = reportAt.mock.calls[0][0];
    [0.5, 0.25, 0].forEach((level, v) => expect(levels[v]).toBeCloseTo(level, 2));
    backend.stop();
    reportAt.mockClear();
    await new Promise((r) => setTimeout(r, 60));
    expect(reportAt).not.toHaveBeenCalled();
  });
});
