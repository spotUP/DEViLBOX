/**
 * In the browser USBSID-Player renders in its worker, which has no seek. The real worker, player and ring
 * processor run here in one thread: a seek must land on the time, sound there, and keep the ring fed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@stores/useNotificationStore', () => ({ notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('/usbsid-player/usplayer-adapter.js', () => import('../../../../public/usbsid-player/usplayer-adapter.js' as string));
vi.mock('/usbsid-player/usplayer-audio.js', () => import('../../../../public/usbsid-player/usplayer-audio.js' as string));

import { USPlayerEngine } from '../engines/USPlayerEngine';

const RATE = 48000;
const sid = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/eco-fog-goattracker2.sid'))); // its parts differ; Commando's bars come back every 4 s
const playerDir = resolve(__dirname, '../../../../public/usbsid-player');
type Handler = ((e: { data: unknown }) => void) | null;
type Processor = { process(inputs: unknown[], outputs: Float32Array[][]): boolean };

const ports: MessagePort[] = [];
let processor: Processor | null = null;
/** How late the worker's sound arrives: a page that draws takes its messages late. */
let soundDelayMs = 0;

/** Their worker module, in this thread. */
class InlineWorker {
  onmessage: Handler = null;
  onerror: Handler = null;
  private listeners: NonNullable<Handler>[] = [];
  private scope = {
    location: { href: 'http://localhost/usbsid-player/usplayer-worker.js' },
    onmessage: null as Handler,
    postMessage: (data: unknown) => { queueMicrotask(() => { this.onmessage?.({ data }); for (const l of this.listeners) l({ data }); }); },
  };
  private ready: Promise<unknown>;
  constructor() {
    vi.stubGlobal('self', this.scope);
    this.ready = import('../../../../public/usbsid-player/usplayer-worker.js' as string);
  }
  addEventListener(type: string, l: NonNullable<Handler>) { if (type === 'message') this.listeners.push(l); }
  removeEventListener() {}
  postMessage(message: { type?: string; payload?: { wasmUrl?: string; port?: MessagePort } }) {
    const port = message.payload?.port;
    if (message.type === 'clock' && port && soundDelayMs > 0) {
      const send = port.postMessage.bind(port);
      port.postMessage = (sound: unknown) => { setTimeout(() => send(sound), soundDelayMs); };
    }
    // The wasm loader of this build runs in Node, where it reads from disk (see loadPlayer below).
    const data = message.payload?.wasmUrl
      ? { ...message, payload: { ...message.payload, wasmUrl: 'data:text/javascript,export%20default%20()%20%3D%3E%20globalThis.usPlayerWasm()' } } : message;
    // A task, as in a browser: in a microtask the sound on the message ports would never get its turn.
    void this.ready.then(() => setImmediate(() => this.scope.onmessage?.({ data })));
  }
  terminate() {}
}

/** An AudioWorkletNode with their real processor behind a real message port. */
class RingNode {
  port: MessagePort;
  gainNode: { gain: { value: number } } | null = null;
  constructor(_context: unknown, _name: string, options: object) {
    const { port1, port2 } = new MessageChannel();
    ports.push(port1, port2);
    this.port = port1;
    processor = make(port2, options);
  }
  connect(to: { gain: { value: number } }) { this.gainNode = to; }
  disconnect() {}
}
let make: (port: MessagePort, options: object) => Processor;

afterEach(async () => {
  soundDelayMs = 0;
  for (const p of ports.splice(0)) p.close();
  await new Promise((r) => setTimeout(r, 50)); // messages already on their way still need the worker's globals
  vi.unstubAllGlobals();
});

/** The real engine, playing the tune, with its worker, and what comes out of the ring. */
async function startPlayer() {
  vi.resetModules(); // their worker module takes its `self` when it loads
  const url = pathToFileURL(resolve(playerDir, 'usbsid.esm.js')).href;
  const { default: factory } = (await import(/* @vite-ignore */ url)) as { default: (o: object) => Promise<unknown> };
  const wasm = () => factory({ locateFile: (name: string) => resolve(playerDir, name) });
  Object.assign(globalThis, { usPlayerWasm: wasm, USBSIDPlayer: wasm }); // the worker's and the page's copy
  const { PROCESSOR_SRC } = (await import('../../../../public/usbsid-player/usplayer-audio.js' as string)) as { PROCESSOR_SRC: string };
  make = (port, options) => {
    let Registered: (new (o: object) => Processor) | null = null;
    class Base { port = port; }
    new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', PROCESSOR_SRC)(Base, (_n: string, c: new (o: object) => Processor) => { Registered = c; }, RATE);
    return new Registered!(options);
  };
  vi.stubGlobal('Worker', InlineWorker);
  vi.stubGlobal('AudioWorkletNode', RingNode);
  URL.createObjectURL = () => 'blob:sid';
  URL.revokeObjectURL = () => {};
  vi.stubGlobal('fetch', async () => new Response(sid.slice().buffer));
  const gain = () => ({ gain: { value: 1 }, connect() {}, disconnect() {} });
  const context = { sampleRate: RATE, currentTime: 0, state: 'running', destination: {}, audioWorklet: { addModule: async () => {} }, createGain: gain, close: async () => {}, resume: async () => {} };

  const engine = new USPlayerEngine(sid, { mode: 'off', chipModel: '6581', clockSpeed: 985248 });
  await engine.init(null);
  const play = () => engine.play(context as unknown as AudioContext, gain() as unknown as AudioNode);
  await play();
  const adapter = () => Reflect.get(engine, 'adapter') as { _worker: unknown; _audio: { gain: { gain: { value: number } } }; _call(type: 'state', payload: object): Promise<{ playtimeMs: number }> };
  expect(adapter()._worker).toBeTruthy();

  /** Seconds of sound out of the ring; the loudest sample and how much of it was not silence. */
  const listen = async (seconds: number) => {
    let peak = 0;
    let sounding = 0;
    const levels: number[] = []; // one per 128 frames
    const blocks = Math.round((seconds * RATE) / 128);
    for (let b = 0; b < blocks; b++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      processor!.process([], [out]);
      let top = Math.max(...out[0].map(Math.abs));
      // This loop listens faster than real time: an empty ring on a busy machine is a wait, not a hole in the tune.
      for (let wait = 0; top === 0 && wait < 500; wait++) {
        await new Promise((r) => setTimeout(r, 2));
        processor!.process([], [out]);
        top = Math.max(...out[0].map(Math.abs));
      }
      peak = Math.max(peak, top);
      levels.push(Math.sqrt(out[0].reduce((sum, x) => sum + x * x, 0) / 128));
      if (top > 0) sounding++;
      if (b % 8 === 0) await new Promise((r) => setTimeout(r, 2));
    }
    return { peak, sounding: sounding / blocks, levels };
  };
  return { engine, play, adapter, listen };
}

it('goes to a clicked position while their worker renders, and the sound goes on', async () => {
  const { engine, play, adapter, listen } = await startPlayer();
  /** The best place of these levels in the straight run: seconds, and how alike the loudness is there. */
  // Loudness over one frame of the player (20 ms, 8 blocks): block by block it hangs on where in a frame the seek landed.
  const perFrame = (v: number[]) => v.slice(7).map((_, i) => v.slice(i, i + 8).reduce((sum, x) => sum + x, 0) / 8);
  const straight = perFrame((await listen(68)).levels);
  const findIn = (levels: number[]) => {
    const heard = perFrame(levels);
    const mean = (v: number[]) => v.reduce((sum, x) => sum + x, 0) / v.length;
    let best = { at: 0, alike: -1 };
    for (let at = 0; at + heard.length <= straight.length; at++) {
      const there = straight.slice(at, at + heard.length);
      const [mh, mt] = [mean(heard), mean(there)];
      let ab = 0, aa = 0, bb = 0;
      heard.forEach((x, i) => { const y = there[i] - mt; ab += (x - mh) * y; aa += (x - mh) ** 2; bb += y * y; });
      const alike = ab / Math.sqrt(aa * bb || 1);
      if (alike > best.alike) best = { at: (at * 128) / RATE, alike };
    }
    return best;
  };
  for (const target of [61, 31, 46]) {
    if (target === 46) { // stopped, and started from a position
      engine.stop();
      await play();
    }
    expect(engine.seek(target)).toBe(true);
    await (Reflect.get(engine, 'seeking') as Promise<void>);
    await listen(0.5); // their snapshot is up to 0.3 s old
    expect(engine.getCurrentTime()).toBeGreaterThan(target - 1);
    expect(engine.getCurrentTime()).toBeLessThan(target + 3);
    expect(adapter()._audio.gain.gain.value).toBe(1);
    const heard = await listen(4); // longer than the ring holds
    expect(heard.peak).toBeGreaterThan(0.03);
    expect(heard.sounding).toBeGreaterThan(0.8);
    const place = findIn(heard.levels);
    expect.soft(place.alike).toBeGreaterThan(0.96); // measured 0.98 to 1 at the right place, 0.94 at most anywhere else
    expect.soft(Math.abs(place.at - target)).toBeLessThan(1.5);
  }
  engine.dispose();
}, 120000);

it('still sounds, at the clicked time, after many clicks in a row', async () => {
  const { engine, adapter, listen } = await startPlayer();
  const audible = async (target: number) => {
    await engine.whenSeeked();
    const at = (await adapter()._call('state', {})).playtimeMs / 1000;
    const heard = await listen(2);
    console.info(`target ${target} at ${at.toFixed(2)} peak ${heard.peak.toFixed(3)} sounding ${heard.sounding.toFixed(2)}`);
    expect.soft(Math.abs(at - target)).toBeLessThan(1);
    expect.soft(heard.peak).toBeGreaterThan(0.03);
    expect.soft(heard.sounding).toBeGreaterThan(0.8);
    expect.soft(adapter()._audio.gain.gain.value).toBe(1);
  };
  await listen(1);
  for (const target of [31, 61, 153, 61, 61, 31]) { // positions 4, 8 and 20
    const t0 = performance.now();
    expect(engine.seek(target)).toBe(true);
    await engine.whenSeeked();
    console.info(`usplayer seek ${target}: ${Math.round(performance.now() - t0)} ms`);
    await audible(target);
  }
  // Clicks while an earlier one still runs, at different points of its run.
  for (const [wait, target] of [[0, 61], [150, 31], [400, 100], [30, 61], [700, 8], [0, 61], [200, 61], [100, 31]]) {
    await new Promise((r) => setTimeout(r, wait));
    expect(engine.seek(target)).toBe(true);
  }
  await audible(31);
  engine.seek(40); // right after a seek: their time report is still an old one
  await audible(40);
  engine.seek(400); // past the end of the song: the tune goes round
  await audible(400);
  engine.dispose();
}, 120000);

it('still sounds after many clicks in a row on a busy page, which gets the sound late', async () => {
  soundDelayMs = 200;
  const { engine, adapter, listen } = await startPlayer();
  await listen(1);
  for (let round = 0; round < 3; round++) { // ahead only: a click back loads the tune again, with a new count
    for (const step of [20, 40, 60, 80]) {
      expect(engine.seek(round * 80 + step)).toBe(true);
      await new Promise((r) => setTimeout(r, 400));
    }
    await engine.whenSeeked();
    const at = (await adapter()._call('state', {})).playtimeMs / 1000;
    expect.soft(Math.abs(at - (round * 80 + 80))).toBeLessThan(1);
    await new Promise((r) => setTimeout(r, 500));
    const heard = await listen(2);
    console.info(`target round ${round} at ${at.toFixed(2)} peak ${heard.peak.toFixed(3)} sounding ${heard.sounding.toFixed(2)}`);
    expect.soft(heard.peak).toBeGreaterThan(0.03);
    expect.soft(heard.sounding).toBeGreaterThan(0.8);
  }
  engine.dispose();
}, 120000);
