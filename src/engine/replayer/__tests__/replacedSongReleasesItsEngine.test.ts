/**
 * Opening songs of many formats must not pile up engines: each kept its worklet node and wasm memory
 * until the browser answered "Out of memory: Cannot allocate Wasm memory for new instance".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ loadGate: Promise.resolve() as Promise<void> }));

vi.mock('@/utils/audio-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getDevilboxAudioContext: () => ctx,
}));

const ctx = {
  sampleRate: 48000,
  currentTime: 0,
  destination: {},
  createGain: () => ({ connect() {}, disconnect() {}, context: ctx, gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {} } }),
  audioWorklet: { addModule: () => h.loadGate },
};

/** Nodes made and not yet told to end: Chrome keeps exactly these running. */
const liveNodes = new Set<unknown>();
vi.stubGlobal('AudioWorkletNode', class {
  port: { onmessage: ((e: unknown) => void) | null; postMessage(m: { type?: string }): void } = { onmessage: null, postMessage: (m: { type?: string }) => { if (m?.type === 'dispose') liveNodes.delete(this); } };
  constructor() {
    liveNodes.add(this);
    // the worklet's answer to init (V2M words it differently)
    setTimeout(() => { for (const type of ['ready', 'initialized']) this.port.onmessage?.({ data: { type } }); }, 0);
  }
  connect() {}
  disconnect() {}
  addEventListener() {}
});
vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' }));

import { liveEngines } from '@/engine/wasm/WASMSingletonBase';
import { releaseSongEngines } from '../NativeEngineRouting';
import { setDJEngineHolder } from '@/engine/dj/DJPhase';
import { HivelyEngine } from '@/engine/hively/HivelyEngine';
import { JamCrackerEngine } from '@/engine/jamcracker/JamCrackerEngine';
import { MusicLineEngine } from '@/engine/musicline/MusicLineEngine';
import { V2MEngine } from '@/engine/v2m/V2MEngine';
import { UADEEngine } from '@/engine/uade/UADEEngine';
import { SunTronicSongEngine } from '@/engine/suntronic/SunTronicSongEngine';

const bytes = new ArrayBuffer(4);
const songs = [
  { cls: HivelyEngine, song: { hivelyFileData: bytes } },
  { cls: JamCrackerEngine, song: { jamCrackerFileData: bytes } },
  { cls: MusicLineEngine, song: { musiclineFileData: new Uint8Array(4) } },
  { cls: V2MEngine, song: { v2mFileData: bytes } },
];

const clear = () => { for (const e of [...liveEngines]) e.dispose(); };
beforeEach(() => { h.loadGate = Promise.resolve(); });
afterEach(() => { setDJEngineHolder(null); clear(); });

describe('a replaced song lets go of its engine', () => {
  it('keeps one live node however many formats are opened', async () => {
    for (const { cls, song } of songs) {
      await releaseSongEngines(song);
      await cls.getInstance().ready();
      expect(liveNodes.size, cls.name).toBe(1);
      expect(liveEngines.size, cls.name).toBe(1);
    }
    await releaseSongEngines({});
    expect(liveNodes.size).toBe(0);
    expect(V2MEngine.hasInstance()).toBe(false);
  });

  it('keeps the engine the new song plays on', async () => {
    const engine = HivelyEngine.getInstance();
    await engine.ready();
    await releaseSongEngines(songs[0].song);
    expect(HivelyEngine.getInstance()).toBe(engine);
    expect(liveNodes.size).toBe(1);
  });

  it('keeps an engine that more than the song uses, and every engine while DJ decks run', async () => {
    const uade = UADEEngine.getInstance();
    await releaseSongEngines({});
    expect(liveEngines.has(uade)).toBe(true);
    HivelyEngine.getInstance();
    setDJEngineHolder({} as never);
    await releaseSongEngines({});
    expect(HivelyEngine.hasInstance()).toBe(true);
  });

  it.each([['a base engine', JamCrackerEngine], ['SunTronic', SunTronicSongEngine]])('%s released while it loads makes no node and leaves nobody waiting', async (_n, cls) => {
    let open = () => {};
    h.loadGate = new Promise<void>((r) => { open = r; });
    const before = liveNodes.size;
    const engine = cls.getInstance();
    await releaseSongEngines({});
    await engine.ready();
    open();
    await new Promise((r) => setTimeout(r, 20));
    expect(liveNodes.size).toBe(before);
  });
});
