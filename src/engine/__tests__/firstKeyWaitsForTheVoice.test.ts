/**
 * The first key pressed on a synth whose voice is still loading was dropped (Hippel CoSo and six siblings), and a MAME chip
 * kept the key but lost its release, so the note hung. The keyboard does not wait for a synth: the synth has to. Each row
 * presses and releases a key before the voice exists, then lets the voice finish: the note plays, then ends.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const node = () => ({ gain: { value: 1, setValueAtTime() {} }, connect() {}, disconnect() {} });
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000, createGain: node }),
  audioNow: () => 0,
}));

import { HippelCoSoEngine } from '@/engine/hippelcoso/HippelCoSoEngine';
import { HippelCoSoSynth } from '@/engine/hippelcoso/HippelCoSoSynth';
import { CalfMonoSynthImpl } from '@/engine/calf-mono/CalfMonoSynth';
import { CZ101Synth } from '@/engine/cz101/CZ101Synth';
import { DB303Synth } from '@/engine/db303/DB303Synth';
import { SunVoxEngine } from '@/engine/sunvox/SunVoxEngine';
import { SunVoxSynth } from '@/engine/sunvox/SunVoxSynth';
import { SunVoxModularSynth } from '@/engine/sunvox-modular/SunVoxModularSynth';
import { WAMSynth } from '@/engine/wam/WAMSynth';
import { MAMEBaseSynth } from '@/engine/mame/MAMEBaseSynth';
import { DEFAULT_HIPPEL_COSO } from '@/types/instrument/defaults';

interface Rig { attack(): void; release(): void; finish(): void; fail?(): void; heard: string[] }
type Fields = Record<string, unknown>;

const ON = ['noteOn', 'envelope'], OFF = ['noteOff', 'keyOff', 'gateOff'];
/** A message port that keeps the note messages, one entry per run of the same kind. */
function recorder(): { heard: string[]; hear(type: string): void; worklet: Fields } {
  const heard: string[] = [];
  const hear = (type: string) => {
    const kind = ON.includes(type) ? 'on' : OFF.includes(type) ? 'off' : type === 'play' ? 'play' : '';
    if (kind && heard[heard.length - 1] !== kind) heard.push(kind);
  };
  return { heard, hear, worklet: { port: { postMessage: (m: { type: string }) => hear(m.type) }, connect() {}, disconnect() {} } };
}
function deferred<T = void>() {
  let resolve!: (v: T) => void, reject!: (e: Error) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const fields = (o: object) => o as unknown as Fields;

function sunVoxEngine(hear: (t: string) => void, loaded: Promise<number>) {
  vi.spyOn(SunVoxEngine, 'getInstance').mockReturnValue({
    output: node(), ready: async () => {}, createHandle: async () => 1, loadSynth: () => loaded,
    sendMessage: (m: { type: string }) => hear(m.type), noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff'),
    play: () => hear('play'), stop: () => {},
  } as never);
}

const RIGS: Record<string, () => Rig> = {
  HippelCoSoSynth: () => {
    const { heard, hear } = recorder();
    const handle = deferred<number>();
    vi.spyOn(HippelCoSoEngine, 'getInstance').mockReturnValue({
      output: node(), ready: async () => {}, waitForPlayerHandle: () => handle.promise, sendMessage: (m: { type: string }) => hear(m.type),
    } as never);
    const s = new HippelCoSoSynth();
    void s.setInstrument(DEFAULT_HIPPEL_COSO);
    return { heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease('C-4', 2), finish: () => handle.resolve(0) };
  },
  CalfMonoSynth: () => {
    const { heard, worklet } = recorder();
    const init = deferred();
    const s = new CalfMonoSynthImpl();
    Object.assign(fields(s), { _initPromise: init.promise, node: worklet });
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease('C-4', 2),
      finish: () => { fields(s).ready = true; init.resolve(); }, fail: () => init.reject(new Error('no WASM')),
    };
  },
  CZ101Synth: () => {
    const { heard, hear } = recorder();
    const init = deferred();
    const s = new CZ101Synth();
    // The worklet node exists before its WASM runs, and drops what it gets until then.
    const port = { postMessage: (m: { type: string }) => { if (fields(s).isInitialized) hear(m.type); } };
    Object.assign(fields(s), { initPromise: init.promise, workletNode: { port } });
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease('C-4', 2),
      finish: () => { fields(s).isInitialized = true; init.resolve(); }, fail: () => init.reject(new Error('no WASM')),
    };
  },
  DB303Synth: () => {
    const { heard, worklet } = recorder();
    vi.spyOn(DB303Synth.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockResolvedValue();
    const s = new DB303Synth();
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease(2),
      finish: () => { fields(s).workletNode = worklet; (fields(s)._resolveInit as () => void)(); fields(s)._resolveInit = null; },
      fail: () => (fields(s)._rejectInit as (e: Error) => void)(new Error('no WASM')),
    };
  },
  SunVoxSynth: () => {
    const { heard, hear } = recorder();
    const loaded = deferred<number>();
    sunVoxEngine(hear, loaded.promise);
    const s = new SunVoxSynth();
    void s.setModule(new ArrayBuffer(4)).catch(() => {});
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease('C-4', 2),
      finish: () => loaded.resolve(1), fail: () => loaded.reject(new Error('bad module')),
    };
  },
  SunVoxModularSynth: () => {
    const { heard, hear } = recorder();
    sunVoxEngine(hear, Promise.resolve(1));
    const built = deferred();
    vi.spyOn(SunVoxModularSynth.prototype as unknown as { _buildGraph(): Promise<void> }, '_buildGraph').mockReturnValue(built.promise);
    const s = new SunVoxModularSynth({ modules: [], connections: [] } as never);
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease('C-4', 2),
      finish: () => { Object.assign(fields(s), { _handle: 1, _noteTargetSvId: 1 }); built.resolve(); },
    };
  },
  WAMSynth: () => {
    const { heard, hear } = recorder();
    const init = deferred();
    vi.spyOn(WAMSynth.prototype as unknown as { _initialize(): Promise<void> }, '_initialize').mockReturnValue(init.promise);
    const s = new WAMSynth({ moduleUrl: 'x', pluginState: null } as never);
    fields(s)._sendMidi = ([status]: number[]) => hear(status === 0x90 ? 'noteOn' : 'noteOff');
    return {
      heard, attack: () => { s.triggerAttack('C-4', 1); }, release: () => { s.triggerRelease('C-4', 2); },
      finish: () => { Object.assign(fields(s), { _isInitialized: true, _wamInstance: {} }); init.resolve(); },
      fail: () => init.reject(new Error('no plugin')),
    };
  },
  MAMEBaseSynth: () => {
    const { heard, hear, worklet } = recorder();
    const s = Object.assign(Object.create(MAMEBaseSynth.prototype) as object, {
      _disposed: false, _isReady: false, workletNode: null, _pendingCalls: [], heldNotes: new Map(), chipName: 'test', noteGain: 1, notePan: 128, oscCallbacks: new Set(),
      effectRouter: { resetChannel() {} }, resetMacros() {}, releaseMacros() {}, restoreBend() {},
      writeKeyOn: () => hear('noteOn'), writeKeyOff: () => { if (fields(s).workletNode) hear('noteOff'); },
    }) as unknown as MAMEBaseSynth;
    return {
      heard, attack: () => s.triggerAttack('C-4', 1), release: () => s.triggerRelease(2),
      finish: () => { fields(s).workletNode = worklet; (fields(s).handleWorkletMessage as (m: object) => void).call(s, { type: 'ready' }); },
    };
  },
};

const settle = () => new Promise((r) => setTimeout(r, 5));

describe('a key pressed before the voice exists', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it.each(Object.keys(RIGS))('%s plays it once the voice is there, and ends it', async (name) => {
    const rig = RIGS[name]!();
    await settle();
    rig.attack();
    rig.release();
    expect(rig.heard, 'nothing before the voice exists').toEqual([]);
    rig.finish();
    await settle();
    expect(rig.heard).toEqual(['on', 'off']);
  });

  it.each(Object.keys(RIGS))('%s: a release after the voice arrived still ends the waiting key', async (name) => {
    const rig = RIGS[name]!();
    await settle();
    rig.attack();
    rig.finish();
    await settle();
    rig.release();
    await settle();
    expect(rig.heard).toEqual(['on', 'off']);
  });

  it.each(Object.keys(RIGS).filter((n) => RIGS[n]!().fail))('%s: no note and no unhandled error when the load fails', async (name) => {
    const rig = RIGS[name]!();
    await settle();
    rig.attack();
    rig.fail!();
    await settle();
    expect(rig.heard).toEqual([]);
  });
});
