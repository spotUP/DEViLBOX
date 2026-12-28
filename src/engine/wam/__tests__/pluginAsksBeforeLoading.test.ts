/**
 * A song names the address of a plugin's code. Code from another server ran as soon as the song needed the
 * instrument. Now it waits for the person's permission, given on this device for exactly that address.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FOREIGN = 'https://plugins.invalid/synth/index.js';
const g = globalThis as unknown as { __ran?: number };
const { importModule } = vi.hoisted(() => ({ importModule: vi.fn() }));
vi.mock('../importModule', () => ({ importModule }));

const param = (value = 0) => ({ value, setValueAtTime: () => {}, linearRampToValueAtTime: () => {} });
const audioNode = () => ({ gain: param(1), connect: vi.fn(), disconnect: vi.fn(), numberOfInputs: 1 });
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: audioNode, audioWorklet: { addModule: () => Promise.resolve() } }),
  getNativeAudioNode: () => audioNode(),
  noteToMidi: () => 60,
}));
vi.mock('tone', () => {
  class Gain {
    gain: { value: number };
    constructor(v = 1) { this.gain = { value: v }; }
    connect() { return this; }
    disconnect() { return this; }
    dispose() { return this; }
  }
  class ToneAudioNode { dispose() { return this; } }
  return { Gain, ToneAudioNode };
});

import { WAMSynth } from '../WAMSynth';
import { WAMEffectNode } from '../WAMEffectNode';
import { importPlugin, importPluginGui } from '../pluginGate';
import { ALLOWED_PLUGINS_KEY, usePluginPermissionStore } from '@/stores/usePluginPermissionStore';

const permissions = () => usePluginPermissionStore.getState();
const setParameterValues = vi.fn(async () => {});
const scheduleEvents = vi.fn();
/** What a plugin module exports: a factory. */
const plugin = () => ({
  descriptor: { name: 'Test', isInstrument: true }, setParameterValues,
  audioNode: { ...audioNode(), scheduleEvents, setParameterValues },
});
const answer = (over: Partial<Response> = {}) => ({ ok: true, status: 200, redirected: false, url: '', body: null, ...over }) as Response;
const fetchMock = vi.fn(async (_url: string) => answer());

const made: Array<{ dispose(): unknown }> = [];
const keep = <T extends { dispose(): unknown }>(x: T): T => { made.push(x); return x; };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset().mockResolvedValue(answer());
  importModule.mockReset().mockResolvedValue({ default: () => plugin() });
  setParameterValues.mockClear();
  scheduleEvents.mockClear();
  localStorage.clear();
  delete g.__ran;
  usePluginPermissionStore.setState({ allowed: [], waiting: [], deciding: null, declined: [] });
});
afterEach(() => { made.splice(0).forEach((x) => x.dispose()); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const wetDry = (n: WAMEffectNode) => {
  const { wetGain, dryGain } = n as unknown as Record<'wetGain' | 'dryGain', { gain: { value: number } }>;
  return [wetGain.gain.value, dryGain.gain.value];
};

describe('a plugin named by a song', () => {
  it('instrument: nothing is fetched or run, it is silent, and its settings stay', async () => {
    const wam = Object.freeze({ moduleUrl: FOREIGN, pluginState: Object.freeze({ a: 1 }) as Record<string, unknown> });
    const synth = keep(new WAMSynth(wam));
    await synth.ensureInitialized();
    synth.triggerAttack('C4').triggerRelease('C4');
    await synth.setParameter('cutoff', 0.5);
    expect(await synth.createGui()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(importModule).not.toHaveBeenCalled();
    expect(wam).toEqual({ moduleUrl: FOREIGN, pluginState: { a: 1 } });
    expect(permissions().waiting).toEqual([FOREIGN]);
  });

  it('instrument: loads by itself once allowed, with the values set meanwhile', async () => {
    const synth = keep(new WAMSynth({ moduleUrl: FOREIGN, pluginState: null }));
    await synth.ensureInitialized();
    await synth.setParameter('cutoff', 0.5);
    permissions().allow(FOREIGN);
    await synth.ensureInitialized();
    expect(importModule.mock.calls).toEqual([[FOREIGN]]);
    expect(setParameterValues).toHaveBeenCalledWith({ cutoff: { id: 'cutoff', value: 0.5 } });
    synth.triggerAttack('C4');
    expect(scheduleEvents).toHaveBeenCalledTimes(1);
  });

  it('an instrument that is gone does not load when the plugin is allowed later', async () => {
    const synth = keep(new WAMSynth({ moduleUrl: FOREIGN, pluginState: null }));
    await synth.ensureInitialized();
    synth.dispose();
    permissions().allow(FOREIGN);
    await synth.ensureInitialized();
    expect(importModule).not.toHaveBeenCalled();
  });

  it('effect: the dry signal passes until it is allowed, then the plugin gets its stored values', async () => {
    const node = keep(new WAMEffectNode({ moduleUrl: FOREIGN, wet: 1 }));
    await node.ensureInitialized();
    await node.setParameter('drive', 0.7);
    expect(importModule).not.toHaveBeenCalled();
    expect(wetDry(node)).toEqual([0, 1]);
    expect(node.loadFailed).toBe(false);
    permissions().allow(FOREIGN);
    await node.ensureInitialized();
    expect(importModule.mock.calls).toEqual([[FOREIGN]]);
    expect(wetDry(node)).toEqual([1, 0]);
    expect(setParameterValues).toHaveBeenCalledWith({ drive: { value: 0.7 } });
  });

  it('an address that carries its own code never runs, not even after allow()', async () => {
    importModule.mockImplementation((href: string) => import(/* @vite-ignore */ href));
    const code = 'data:text/javascript,globalThis.__ran=1;export default()=>({})';
    expect(permissions().allow(code)).toBe(false);
    await keep(new WAMSynth({ moduleUrl: code, pluginState: null })).ensureInitialized();
    await keep(new WAMEffectNode({ moduleUrl: code })).ensureInitialized();
    expect(g.__ran).toBeUndefined();
    expect(permissions().waiting).toEqual([]);
  });

  it('our own plugin folder loads without a question', async () => {
    await keep(new WAMSynth({ moduleUrl: '/wam/x/index.js', pluginState: null })).ensureInitialized();
    expect(importModule.mock.calls).toEqual([[`${location.origin}/wam/x/index.js`]]);
    expect(permissions().waiting).toEqual([]);
  });
});

describe('the permission', () => {
  it('is for the exact address only', async () => {
    permissions().allow(FOREIGN);
    await expect(importPlugin('https://plugins.invalid/other/index.js')).rejects.toThrow('not allowed');
    await expect(importPlugin(`${FOREIGN}?x=1`)).rejects.toThrow('not allowed');
    await importPlugin('HTTPS://PLUGINS.invalid/synth/index.js#x');
    expect(importModule.mock.calls).toEqual([[FOREIGN]]);
  });

  it('covers the GUI file beside the plugin, and no GUI loads without it', async () => {
    await expect(importPluginGui(FOREIGN, 'gui.js')).rejects.toThrow('not allowed');
    permissions().allow(FOREIGN);
    await importPluginGui(FOREIGN, 'gui.js');
    expect(importModule.mock.calls).toEqual([['https://plugins.invalid/synth/gui.js']]);
  });

  it('does not follow a redirect to another server', async () => {
    permissions().allow(FOREIGN);
    fetchMock.mockResolvedValue(answer({ redirected: true, url: 'https://elsewhere.invalid/x.js' }));
    await expect(importPlugin(FOREIGN)).rejects.toThrow('another server');
    await expect(importPluginGui(FOREIGN, 'gui.js')).rejects.toThrow('another server');
    fetchMock.mockResolvedValue(answer({ redirected: true, url: `${location.origin}/api/share/x` }));
    await expect(importPlugin('/wam/x.js')).rejects.toThrow('another server');
    expect(importModule).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(answer({ redirected: true, url: 'https://plugins.invalid/synth@1.2/index.js' }));
    await importPlugin(FOREIGN);
    expect(importModule).toHaveBeenCalledTimes(1);
  });

  it('is kept on the device, can be taken back, and ignores damaged storage', async () => {
    permissions().allow(FOREIGN);
    expect(JSON.parse(localStorage.getItem(ALLOWED_PLUGINS_KEY)!)).toEqual([FOREIGN]);
    permissions().revoke(FOREIGN);
    expect(JSON.parse(localStorage.getItem(ALLOWED_PLUGINS_KEY)!)).toEqual([]);
    await expect(importPlugin(FOREIGN)).rejects.toThrow('not allowed');
    localStorage.setItem(ALLOWED_PLUGINS_KEY, JSON.stringify([FOREIGN, 'data:text/javascript,1', 7, '/api/x']));
    window.dispatchEvent(new StorageEvent('storage', { key: ALLOWED_PLUGINS_KEY }));
    expect(permissions().allowed).toEqual([FOREIGN]);
  });

  it('one Do Not Load ends the questions of a song with many plugins', () => {
    permissions().request(FOREIGN);
    permissions().request('https://b.invalid/x.js');
    permissions().decline(FOREIGN);
    permissions().request('https://b.invalid/x.js');
    expect(permissions().waiting).toEqual([]);
  });
});

it('no other file imports code from an address it is handed', () => {
  // Reviewed: these addresses are fixed in our source, never taken from a song.
  const FIXED = ['engine/wam/importModule.ts', 'engine/shrinkler/shrinklerWorker.ts', 'engine/replayer/NativeEngineRouting.ts',
    'engine/audio/loadOnce.ts', 'engine/dj/DeckKeyLock.ts', 'engine/deepsid/engines/USPlayerEngine.ts'];
  const src = resolve('src');
  const found = (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.replaceAll('\\', '/'))
    .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\.|^test\//.test(f))
    .filter((f) => /\bimport\(\s*(?:\/\*.*?\*\/\s*)*[^\s'"`/)]/.test(
      readFileSync(join(src, f), 'utf8').replace(/typeof import\(|^\s*(?:\*|\/\/).*$/gm, '')));
  expect(found.sort()).toEqual(FIXED.sort());
});
