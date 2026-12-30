/** OberheimDmxSynth against a stand-in for its worklet: silent and asking without ROM files, what it posts, held buttons, the memory, its end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Post = { type: string; [k: string]: unknown };
const h = vi.hoisted(() => ({ stored: null as Uint8Array | null, ended: [] as unknown[], updates: [] as unknown[], instruments: [] as unknown[], onFetch: () => {} }));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));
vi.mock('@engine/audio/loadOnce', async (orig) => ({ ...(await orig<object>()), addWorkletModuleOnce: async () => undefined }));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => undefined }));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: (node: unknown) => h.ended.push(node) }));
vi.mock('@engine/mame/MAMEROMStore', () => ({ loadROM: async () => h.stored, saveROM: async () => undefined }));
vi.mock('@/stores/storeAccess', async (orig) => ({
  ...(await orig<object>()),
  getInstrumentStoreRefOrNull: () => ({ getState: () => ({ currentInstrumentId: 1, instruments: h.instruments, updateInstrumentRealtime: (id: number, u: unknown) => h.updates.push([id, u]) }) }),
}));

import { useRomDialogStore } from '@stores/useRomDialogStore';
import { useTransportStore } from '@stores/useTransportStore';
import { OberheimDmxSynth } from '../OberheimDmxSynth';
import { PARAMS, at, dmxValues } from '../machine';
import { fullImage, sampleImage } from './testRoms';

let nodes: Array<{ posts: Post[]; answer: (data: object) => void }> = [];
class FakeNode {
  port: { onmessage: ((e: { data: object }) => void) | null; postMessage: (m: Post) => void };
  constructor() {
    const posts: Post[] = [];
    this.port = { onmessage: null, postMessage: (m) => { posts.push(m); if (m.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } })); } };
    nodes.push({ posts, answer: (data) => this.port.onmessage?.({ data }) });
  }
  connect() {}
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const open: OberheimDmxSynth[] = [];
const make = async (config = {}, id = 1) => { const s = new OberheimDmxSynth(config, id); open.push(s); await s.ensureInitialized(); return { s, node: nodes.at(-1)! }; };

beforeEach(() => {
  nodes = []; h.stored = sampleImage(); h.ended = []; h.updates = []; h.instruments = []; h.onFetch = () => {};
  useRomDialogStore.setState({ pendingRomRequest: null, missingRoms: {}, skippedThisSession: {}, openInstrumentId: null });
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('fetch', async () => { h.onFetch(); return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1), text: async () => '' }; });
});
afterEach(() => { open.splice(0).forEach((s) => s.dispose()); vi.unstubAllGlobals(); });

describe('the ROM files', () => {
  it('missing: no ROM goes to the engine, a played note opens the upload dialog, and files loaded there reach every running DMX', async () => {
    h.stored = null;
    const a = await make({}, 1), b = await make({}, 2);
    expect([a, b].map(({ node }) => node.posts.some((p) => p.type === 'rom'))).toEqual([false, false]);
    expect(a.s.status).toMatchObject({ samples: false, firmware: false });
    await vi.waitFor(() => expect(useRomDialogStore.getState().missingRoms[1]).toBe('OberheimDMX'));
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
    a.s.triggerAttack('C2', undefined, 0.5);
    await vi.waitFor(() => expect(useRomDialogStore.getState().pendingRomRequest?.synthType).toBe('OberheimDMX'));
    a.s.loadROM(0, fullImage());
    for (const { s, node } of [a, b]) {
      expect(node.posts.find((p) => p.type === 'rom')?.firmware).toBe(true);
      expect(s.status).toMatchObject({ samples: true, firmware: true });
    }
  });

  it('stored: they are used without asking', async () => {
    const { s, node } = await make();
    expect(node.posts.find((p) => p.type === 'rom')?.firmware).toBe(false);
    expect(s.status.samples).toBe(true);
    await settle();
    expect(useRomDialogStore.getState().pendingRomRequest).toBeNull();
  });
});

describe('notes and controls', () => {
  it('a note names its card, variation, level and time; one played while loading waits', async () => {
    const s = new OberheimDmxSynth({}, 1);
    open.push(s);
    s.triggerAttack('C2', undefined, 0.5); // MIDI 36
    await s.ensureInitialized();
    const { posts } = nodes[0];
    expect(posts.filter((p) => p.type === 'noteOn')).toEqual([{ type: 'noteOn', card: 0, variation: 3, level: 0.5 }]);
    expect(posts.findIndex((p) => p.type === 'rom')).toBeLessThan(posts.findIndex((p) => p.type === 'noteOn'));
    s.triggerAttack('F#2', 1.5, 1);
    s.triggerRelease('F#2', 2);
    expect(posts.at(-1)).toEqual({ type: 'noteOn', card: 2, variation: 1, level: 1, time: 1.5 });
    s.setKeyLevel(42, 0.25, 1.6);
    expect(posts.at(-1)).toEqual({ type: 'level', card: 2, level: 0.25, time: 1.6 });
    s.triggerRelease();
    expect(posts.at(-1)?.type).toBe('allNotesOff');
  });

  it('Note Velocity set to Variation picks the button', async () => {
    const params = dmxValues();
    params[at('velocity')] = 1;
    const { s, node } = await make({ params });
    s.triggerAttack('C2', undefined, 0.2);
    expect(node.posts.at(-1)).toMatchObject({ card: 0, variation: 1, level: 1 });
  });

  it('every row reaches the engine from the stored settings', async () => {
    const { s, node } = await make();
    const params = dmxValues();
    for (const [index, p] of PARAMS.entries()) {
      const value = params[index] === p.max ? p.min : p.max;
      params[index] = value;
      s.applyConfig({ params: [...params] });
      expect(node.posts.at(-1), p.key).toEqual({ type: 'setParam', index, value });
    }
  });

  it('a button the panel holds stays down when another setting is stored', async () => {
    const { s, node } = await make();
    s.setRow(at('record'), 1);
    const params = dmxValues();
    params[at('bass_volume')] = 30;
    s.applyConfig({ params });
    expect(node.posts.filter((p) => p.index === at('record')).map((p) => p.value)).toEqual([1]);
    s.setRow(at('record'), 0);
    expect(node.posts.at(-1)).toMatchObject({ index: at('record'), value: 0 });
  });

  it('follows the song', async () => {
    const { node } = await make();
    useTransportStore.setState({ bpm: 143 });
    expect(node.posts.at(-1)).toMatchObject({ type: 'transport', bpm: 143 });
  });
});

it('the memory of the unit goes into the song and comes back', async () => {
  const { s, node } = await make();
  const stored = dmxValues(); stored[0] = 12;
  h.instruments = [{ id: 1, oberheimDmx: { params: stored } }];
  const ram = Uint8Array.from({ length: 8192 }, (_, i) => i & 255);
  node.answer({ type: 'ram', data: ram });
  const [id, update] = h.updates[0] as [number, { oberheimDmx: { params: number[]; state: number[] } }];
  expect([id, update.oberheimDmx.params[0], update.oberheimDmx.state.length]).toEqual([1, 12, 2048]);
  const before = node.posts.length;
  s.applyConfig({ params: dmxValues(), state: update.oberheimDmx.state });
  expect(node.posts.slice(before)).toEqual([]);
  const next = await make(update.oberheimDmx);
  expect(next.node.posts.find((p) => p.type === 'loadRam')?.data).toEqual(ram);
});

it('ends its worklet, and makes none when it is disposed while it loads', async () => {
  const { s } = await make();
  s.dispose();
  expect(h.ended.length).toBe(1);
  const late = new OberheimDmxSynth({}, 1);
  h.onFetch = () => late.dispose();
  await late.ensureInitialized();
  expect(nodes.length).toBe(1);
});
