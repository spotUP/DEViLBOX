/**
 * loadWASMAssets swallowed a failed addModule and marked the context as loaded: every later instance of that
 * synth then had no worklet for the life of the page, without a message, and its ready promise never settled.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const audio = vi.hoisted(() => ({ addModule: vi.fn() }));
vi.mock('@/utils/audio-context', async (importOriginal) => {
  const node = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
  const context = { sampleRate: 48000, destination: {}, createGain: node, audioWorklet: { addModule: audio.addModule } };
  return { ...(await importOriginal<object>()), getDevilboxAudioContext: () => context };
});
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: vi.fn() }));

import { createWASMAssetsCache, loadWASMAssets, WASMSingletonBase, type WASMAssetsCache } from '../WASMSingletonBase';
import { DB303Synth } from '../../db303/DB303Synth';
import { KlysEngine } from '../../klystrack/KlysEngine';
import { MusicLineEngine } from '../../musicline/MusicLineEngine';
import { UADEEngine } from '../../uade/UADEEngine';

const config = { dir: 'x', workletFile: 'X.worklet.js', wasmFile: 'X.wasm', jsFile: 'X.js' };
const loadError = () => Object.assign(new Error("Unable to load a worklet's module."), { name: 'AbortError' });

/** The first `times` requests for the worklet file fail; a registered module defines its processor. */
let failuresLeft = 0;
let registered = false;
const sent: Array<{ type: string }> = [];

class FakeWorkletNode {
  port = {
    onmessage: null as ((e: { data: { type: string } }) => void) | null,
    postMessage: (message: { type: string }) => {
      sent.push(message);
      if (message.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
    },
  };
  constructor() { if (!registered) throw new Error('The node name is not defined in AudioWorkletGlobalScope'); }
  connect() { /* fake */ }
  disconnect() { /* fake */ }
}

beforeEach(() => {
  failuresLeft = 0;
  registered = false;
  sent.length = 0;
  audio.addModule.mockReset();
  audio.addModule.mockImplementation(async (url: string) => {
    if (!/\/(DB303|X)\.worklet\.js/.test(url)) return;
    if (failuresLeft > 0) { failuresLeft--; throw loadError(); }
    registered = true;
  });
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' })));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const context = () => ({ audioWorklet: { addModule: audio.addModule } }) as unknown as AudioContext;
const settled = (p: Promise<unknown>) =>
  Promise.race([p.then(() => 'ready', () => 'failed'), new Promise((r) => setTimeout(() => r('never settles'), 200))]);

describe('a failed worklet module load', () => {
  it('is tried again at once under a new address (a browser may remember the failed one)', async () => {
    failuresLeft = 1;
    await loadWASMAssets(context(), createWASMAssetsCache(), config);
    const urls = audio.addModule.mock.calls.map(([url]) => url as string).filter((u) => u.includes('X.worklet.js'));
    expect(urls).toHaveLength(2);
    expect(urls[1]).not.toBe(urls[0]);
    expect(registered).toBe(true);
  });

  it('is reported to the caller and leaves the next call free to load', async () => {
    const cache = createWASMAssetsCache();
    const ctx = context();
    failuresLeft = 2;
    await expect(loadWASMAssets(ctx, cache, config)).rejects.toThrow('Unable to load');
    await loadWASMAssets(ctx, cache, config);
    expect(registered).toBe(true);
  });

  it('is told apart from a module that is already registered', async () => {
    audio.addModule.mockRejectedValue(Object.assign(new Error('already registered'), { name: 'NotSupportedError' }));
    await expect(loadWASMAssets(context(), createWASMAssetsCache(), config)).resolves.toBeUndefined();
  });

  it('a missing WASM file is a failed load too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadWASMAssets(context(), createWASMAssetsCache(), config)).rejects.toThrow('404');
  });

  it('leaves a TB303 that says it failed, and plays after the next wait', async () => {
    failuresLeft = 2;
    const synth = new DB303Synth();
    expect(await settled(synth.ensureInitialized())).toBe('failed');
    synth.triggerAttack('C2', 0);
    expect(sent.some((m) => m.type === 'noteOn'), 'no worklet: the note is lost').toBe(false);
    expect(await settled(synth.ensureInitialized())).toBe('ready');
    synth.triggerAttack('C2', 0);
    expect(sent.some((m) => m.type === 'noteOn')).toBe(true);
  });

  it('leaves a singleton engine that says it failed, and starts on the next wait', async () => {
    class Engine extends WASMSingletonBase {
      static cache: WASMAssetsCache = createWASMAssetsCache();
      constructor() { super(); void this.initialize(Engine.cache); }
      protected getLoaderConfig() { return config; }
      protected createNode() {
        this.workletNode = new AudioWorkletNode(this.audioContext, 'x');
        this._resolveInit?.();
      }
    }
    failuresLeft = 2;
    const engine = new Engine();
    expect(await settled(engine.ready())).toBe('failed');
    expect(await settled(engine.ready())).toBe('ready');
  });

  // Each of these waited forever: the start had failed, and nobody told the one who waits.
  it.each([
    ['opening a song on UADE', () => UADEEngine.getInstance().load(new ArrayBuffer(8), 'song.dz')],
    ['starting MusicLine', () => MusicLineEngine.getInstance().ready()],
    ['exporting a klystrack song', () => KlysEngine.getInstance().serializeSong()],
    ['exporting a klystrack song with added instruments', () => KlysEngine.getInstance().serializeSongWith([], new Uint8Array(256))],
  ])('%s fails when the engine file is missing', async (_what, wait) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    expect(await settled(wait())).toBe('failed');
  });
});
