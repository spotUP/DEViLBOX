/**
 * loadWASMAssets swallowed a failed addModule and marked the context as loaded: every later instance of that
 * synth then had no worklet for the life of the page, without a message, and its ready promise never settled.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const audio = vi.hoisted(() => ({ addModule: vi.fn() }));
vi.mock('@/utils/audio-context', async (importOriginal) => {
  const node = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
  const context = { sampleRate: 48000, destination: {}, state: 'running', createGain: node, audioWorklet: { addModule: audio.addModule }, decodeAudioData: async () => ({ duration: 1 }) };
  return { ...(await importOriginal<object>()), getDevilboxAudioContext: () => context };
});
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: vi.fn() }));

import { createWASMAssetsCache, loadWASMAssets, WASMSingletonBase, type WASMAssetsCache } from '../WASMSingletonBase';
import { DB303Synth } from '../../db303/DB303Synth';
import { KlysEngine } from '../../klystrack/KlysEngine';
import { MusicLineEngine } from '../../musicline/MusicLineEngine';
import { UADEEngine } from '../../uade/UADEEngine';
import { GeonkickEngine } from '../../geonkick/GeonkickEngine';
import { SunVoxEngine } from '../../sunvox/SunVoxEngine';
import { SunTronicSongEngine } from '../../suntronic/SunTronicSongEngine';
import { GTUltraEngine } from '../../gtultra/GTUltraEngine';
import { CheeseCutterEngine } from '../../cheesecut/CheeseCutterEngine';
import { SIDDubSynths } from '../../dub/SIDDubSynths';
import { TunefishSynth } from '../../tunefish/TunefishSynth';
import { WaveSabreSynth } from '../../wavesabre/WaveSabreSynth';
import { OidosSynth } from '../../oidos/OidosSynth';
import { PinkTromboneSynth } from '../../pinktrombone/PinkTromboneSynth';
import { DX7Synth } from '../../dx7/DX7Synth';
import { DECtalkSynth } from '../../dectalk/DECtalkSynth';
import { OPL3Synth } from '../../opl3/OPL3Synth';
import { OpenWurliSynth } from '../../openwurli/OpenWurliSynth';
import { VL1SynthEngine } from '../../vl1/VL1Synth';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useRomDialogStore } from '@/stores/useRomDialogStore';
import type { InstrumentConfig } from '@/types/instrument/defaults';

const config = { dir: 'x', workletFile: 'X.worklet.js', wasmFile: 'X.wasm', jsFile: 'X.js' };
const loadError = () => Object.assign(new Error("Unable to load a worklet's module."), { name: 'AbortError' });

/** The first `times` requests for the worklet file fail; a registered module defines its processor. */
let failuresLeft = 0;
let registered = false;
/** The worklet file whose requests fail. */
let failing = /\/(DB303|X)\.worklet\.js/;
const sent: Array<{ type: string }> = [];
/** The DX7 worklet starts its engine, then waits for the firmware ROM. */
let needsRom = false;

class FakeWorkletNode {
  port = {
    onmessage: null as ((e: { data: { type: string } }) => void) | null,
    postMessage: (message: { type: string }) => {
      sent.push(message);
      const answer = message.type === 'init' ? (needsRom ? 'wasmLoaded' : 'ready') : message.type === 'loadFirmware' ? 'ready' : null;
      if (answer) queueMicrotask(() => this.port.onmessage?.({ data: { type: answer } }));
    },
  };
  constructor(_context?: unknown, name?: string) {
    // These two answer without an init message.
    if (name === 'pink-trombone-processor' || name === 'vl1-processor') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
    if (!registered) throw new Error('The node name is not defined in AudioWorkletGlobalScope');
  }
  connect() { /* fake */ }
  disconnect() { /* fake */ }
}

beforeEach(() => {
  failuresLeft = 0;
  registered = false;
  needsRom = false;
  failing = /\/(DB303|X)\.worklet\.js/;
  sent.length = 0;
  audio.addModule.mockReset();
  audio.addModule.mockImplementation(async (url: string) => {
    if (!failing.test(url)) return;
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

  // One waiter per engine that starts by itself: told of the failure, and ready on the next wait.
  it.each<[string, () => () => Promise<unknown>]>([
    ['Geonkick', () => { const e = new GeonkickEngine(); return () => e.ready(); }],
    ['SunVox', () => () => SunVoxEngine.getInstance().ready()],
    ['SunTronicResampler', () => () => SunTronicSongEngine.getInstance().ready()],
    ['GTUltra', () => {
      const engine = new GTUltraEngine(getDevilboxAudioContext());
      return () => { engine.init().catch(() => undefined); return engine.ready; };
    }],
    ['CheeseCutter', () => () => {
      const engine = CheeseCutterEngine.getInstance();
      engine.init().catch(() => undefined);
      return engine.ready();
    }],
    ['Tunefish', () => { const s = new TunefishSynth(); return () => s.ensureInitialized(); }],
    ['WaveSabre', () => { const s = new WaveSabreSynth(); return () => s.ensureInitialized(); }],
    ['Oidos', () => { const s = new OidosSynth(); return () => s.ensureInitialized(); }],
    ['PinkTrombone', () => { const s = new PinkTromboneSynth(); return () => s.ensureInitialized(); }],
    ['DX7', () => { const s = new DX7Synth(); return () => s.ensureInitialized(); }],
    ['OPL3', () => { const s = new OPL3Synth(); return () => s.ensureInitialized(); }],
    ['OpenWurli', () => { const s = new OpenWurliSynth(); return () => s.ensureInitialized(); }],
    ['VL1', () => { const s = new VL1SynthEngine(); return () => s.ensureInitialized(); }],
  ])('%s says it failed, and starts on the next wait', async (file, make) => {
    failing = new RegExp(`/${file}\\.worklet\\.js`);
    failuresLeft = Infinity;
    const wait = make();
    expect(await settled(wait())).toBe('failed');
    failuresLeft = 0;
    expect(await settled(wait())).toBe('ready');
  });

  // After GTUltra above: its worklet is loaded, so only the engine file is missing here.
  it('the SID dub sounds say they failed, and start on the next call', async () => {
    registered = true;
    const synths = new SIDDubSynths();
    const context = getDevilboxAudioContext();
    const Ready = FakeWorkletNode.prototype;
    vi.spyOn(Ready, 'connect').mockImplementationOnce(() => { throw loadError(); });
    expect(await settled(synths.init(context))).toBe('failed');
    expect(await settled(synths.init(context))).toBe('ready');
    expect(synths.isReady).toBe(true);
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

  it('a DX7 without its firmware ROM says so, opens the ROM dialog on a played note, and plays once the ROM is given', async () => {
    registered = true;
    needsRom = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('roms/')
      ? { ok: false, status: 404 }
      : { ok: true, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' })));
    useInstrumentStore.setState({ currentInstrumentId: 7, instruments: [{ id: 7, name: 'Bass', type: 'synth', synthType: 'DX7', parameters: {} } as unknown as InstrumentConfig] });
    useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });

    const synth = new DX7Synth();
    expect(await settled(synth.ensureInitialized())).toBe('failed');
    await vi.waitFor(() => expect(useRomDialogStore.getState().missingRoms[7]).toBe('DX7'));
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
    synth.triggerAttack('C3', 0);
    await vi.waitFor(() => expect(useRomDialogStore.getState().pendingRomRequest?.instrumentId).toBe(7));

    expect(() => synth.loadROM(0, new Uint8Array(100))).toThrow('16384');
    synth.loadROM(0, new Uint8Array(16384));
    expect(await settled(synth.ensureInitialized())).toBe('ready');
    expect(await settled(new DX7Synth().ensureInitialized()), 'the next DX7 uses the same ROM').toBe('ready');
  });

  it('a DECtalk whose worker did not load says it failed, and speaks on the next wait', async () => {
    let loads = false;
    vi.stubGlobal('Worker', class {
      onerror: ((e: { message: string }) => void) | null = null;
      onmessage: ((e: { data: unknown }) => void) | null = null;
      terminate() { /* fake */ }
      postMessage({ id }: { id: number }) {
        queueMicrotask(() => (loads ? this.onmessage?.({ data: { id, wav: new Uint8Array(8) } }) : this.onerror?.({ message: 'no script' })));
      }
    });
    const synth = new DECtalkSynth({ text: 'hello' });
    expect(await settled(synth.ensureInitialized())).toBe('failed');
    loads = true;
    expect(await settled(synth.ensureInitialized())).toBe('ready');
    expect(await settled(new DECtalkSynth({ text: ' ' }).ensureInitialized()), 'nothing to say').toBe('ready');
  });
});
