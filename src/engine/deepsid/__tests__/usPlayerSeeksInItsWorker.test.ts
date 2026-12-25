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
const sid = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/hubbard-commando.sid')));
const playerDir = resolve(__dirname, '../../../../public/usbsid-player');
type Handler = ((e: { data: unknown }) => void) | null;
type Processor = { process(inputs: unknown[], outputs: Float32Array[][]): boolean };

const ports: MessagePort[] = [];
let processor: Processor | null = null;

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
  postMessage(message: { payload?: { wasmUrl?: string } }) {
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
  for (const p of ports.splice(0)) p.close();
  await new Promise((r) => setTimeout(r, 50)); // messages already on their way still need the worker's globals
  vi.unstubAllGlobals();
});

it('goes to a clicked position while their worker renders, and the sound goes on', async () => {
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
  await engine.play(context as unknown as AudioContext, gain() as unknown as AudioNode);
  const adapter = Reflect.get(engine, 'adapter') as { _worker: unknown; _audio: { gain: { gain: { value: number } } } };
  expect(adapter._worker).toBeTruthy();

  /** Seconds of sound out of the ring; the loudest sample and how much of it was not silence. */
  const listen = async (seconds: number) => {
    let peak = 0;
    let sounding = 0;
    const blocks = Math.round((seconds * RATE) / 128);
    for (let b = 0; b < blocks; b++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      processor!.process([], [out]);
      const top = Math.max(...out[0].map(Math.abs));
      peak = Math.max(peak, top);
      if (top > 0) sounding++;
      if (b % 8 === 0) await new Promise((r) => setTimeout(r, 2));
    }
    return { peak, sounding: sounding / blocks };
  };
  await listen(1);
  for (const target of [20, 5]) {
    expect(engine.seek(target)).toBe(true);
    await (Reflect.get(engine, 'seeking') as Promise<void>);
    await listen(0.5); // their snapshot is up to 0.3 s old
    expect(engine.getCurrentTime()).toBeGreaterThan(target - 1);
    expect(engine.getCurrentTime()).toBeLessThan(target + 3);
    expect(adapter._audio.gain.gain.value).toBe(1);
    const heard = await listen(4); // longer than the ring holds
    expect(heard.peak).toBeGreaterThan(0.03);
    expect(heard.sounding).toBeGreaterThan(0.8);
  }
  engine.dispose();
}, 60000);
