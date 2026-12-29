/**
 * The first key on a synth that still loads vanished: the attack was posted to a worklet that did not exist yet, or a
 * quick release dropped the waiting key. Each row plays a key before the synth is ready and then lets it finish: a held
 * key must sound, a tapped one must sound and end, and a synth that never loads must stay silent.
 * Siblings: earlyReleaseEndsTheWaitingKey.test.ts, firstKeyWaitsForTheVoice.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Fields = Record<string, unknown>;
type Hear = (type: string) => void;

const param = () => ({ value: 1, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => ({ gain: param(), connect() {}, disconnect() {} });
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ currentTime: 0, sampleRate: 48000, state: 'running', audioWorklet: { addModule: async () => {} }, createGain: node }),
  audioNow: () => 0,
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => ({
  ...(await orig<object>()),
  loadWASMAssets: async (_ctx: unknown, cache: Fields) => { cache.wasmBinary = new ArrayBuffer(1); cache.jsCode = 'x'; },
}));
const kontakt = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock('@stores/useKontaktStore', () => ({ useKontaktStore: { getState: () => kontakt.state } }));
const instruments = vi.hoisted(() => ({ list: null as unknown[] | null }));
vi.mock('@/stores/storeAccess', async (orig) => ({
  ...(await orig<object>()),
  getInstrumentStoreRefOrNull: () => (instruments.list ? { getState: () => ({ instruments: instruments.list }), subscribe: () => () => {} } : null),
}));

const hybridWasm = vi.hoisted(() => ({ ready: null as Promise<object> | null }));
vi.mock('@/lib/import/formats/amigaHybridWasm', async (orig) => ({
  ...(await orig<object>()),
  getAmigaHybridWasm: () => hybridWasm.ready,
  withHybridPatches: () => ({ bytes: new Uint8Array(1) }),
}));

import type { InstrumentConfig } from '@typedefs/instrument';
import { useFormatStore } from '@/stores/useFormatStore';
import '@/engine/registry/sdk/misc'; // registers the two release routes below
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { AmigaHybridKeyEngine } from '@/engine/amigahybrid/AmigaHybridKeyEngine';
import { MAMEEngine } from '@/engine/MAMEEngine';
import { MAMESynth } from '@/engine/MAMESynth';
import { MU2000Synth } from '@/engine/mu2000/MU2000Synth';
import { OidosSynth } from '@/engine/oidos/OidosSynth';
import { PinkTromboneSynth } from '@/engine/pinktrombone/PinkTromboneSynth';
import { PxtoneKeyEngine } from '@/engine/pxtone/PxtoneKeyEngine';
import { SawteethEngine } from '@/engine/sawteeth/SawteethEngine';
import { SawteethSynth } from '@/engine/sawteeth/SawteethSynth';
import { ToneEngine } from '@/engine/ToneEngine';
import { SynthV1Engine } from '@/engine/synthv1/SynthV1Synth';
import { TunefishSynth } from '@/engine/tunefish/TunefishSynth';
import { VFXSynth } from '@/engine/vfx/VFXSynth';
import { WaveSabreSynth } from '@/engine/wavesabre/WaveSabreSynth';
import { playOnKeyboardCopy, releaseOnKeyboardCopy } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { InstrumentKeys } from '../wasm/afterVoiceSetup';

const ON = ['noteOn'], OFF = ['noteOff', 'allNotesOff', 'stop'];
/** What the engine hears, one entry per run of the same kind. */
function recorder(): { heard: string[]; hear: Hear } {
  const heard: string[] = [];
  return { heard, hear: (type) => {
    const kind = ON.includes(type) ? 'on' : OFF.includes(type) ? 'off' : '';
    if (kind && heard.at(-1) !== kind) heard.push(kind);
  } };
}
function deferred<T = void>() {
  let resolve!: (v: T) => void, reject!: (e: Error) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}
const fields = (o: object) => o as unknown as Fields;
const stub = (cls: { prototype: object }, name: string, body: (this: Fields, ...args: never[]) => unknown) =>
  vi.spyOn(cls.prototype as unknown as Record<string, () => unknown>, name).mockImplementation(body as never);
const engine = (cls: { getInstance(): unknown }, methods: object) =>
  vi.spyOn(cls, 'getInstance').mockReturnValue({ output: node(), ready: async () => {}, ...methods });

interface Port { onmessage: ((e: { data: Fields }) => void) | null; postMessage(m: { type: string }): void }
const worklet = (hear: Hear) => ({
  port: { onmessage: null, postMessage: (m) => hear(m.type) } as Port, context: { currentTime: 0 }, connect() {}, disconnect() {},
});
let created: ReturnType<typeof worklet> | null = null;
let listener: Hear = () => {};
vi.stubGlobal('AudioWorkletNode', function () { return (created = worklet((t) => listener(t))); });
vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1), text: async () => '' }));
const workletSays = (type: string) => created!.port.onmessage!({ data: { type } });

interface Rig { attack(): void; release(): void; finish(): void; fail?(): void }
type MakeRig = (hear: Hear) => Rig;
type Keys = Record<'triggerAttack' | 'triggerRelease' | 'noteOn' | 'noteOff', (note: string) => unknown>;

/** A synth that makes its own worklet node: only the node's own messages count, from the 'ready' on. */
function ownNode(make: () => object): MakeRig {
  return (hear) => {
    listener = hear;
    const s = make() as unknown as Keys;
    return {
      attack: () => { if (s.triggerAttack) s.triggerAttack('C4'); else s.noteOn('C4'); },
      release: () => { if (s.triggerRelease) s.triggerRelease('C4'); else s.noteOff('C4'); },
      finish: () => workletSays('ready'), fail: () => workletSays('error'),
    };
  };
}

const RIGS: Record<string, MakeRig> = {
  OidosSynth: ownNode(() => new OidosSynth()),
  TunefishSynth: ownNode(() => new TunefishSynth()),
  WaveSabreSynth: ownNode(() => new WaveSabreSynth('slaughter' as never)),
  PinkTromboneSynth: (hear) => {
    listener = hear;
    const s = new PinkTromboneSynth();
    return { attack: () => s.triggerAttack('C4'), release: () => s.triggerRelease(0), finish: () => workletSays('ready'), fail: () => workletSays('error') };
  },
  SawteethSynth: (hear) => {
    const voice = deferred<number>();
    engine(SawteethEngine, { createPreviewPlayer: () => voice.promise, routePreviewTo() {}, previewNoteOn: () => hear('noteOn'), previewNoteOff: () => hear('noteOff') });
    const s = new SawteethSynth(0);
    return { attack: () => s.triggerAttack('C4'), release: () => s.triggerRelease('C4'), finish: () => voice.resolve(1), fail: () => voice.resolve(-1) };
  },
  PxtoneKeyEngine: (hear) => {
    const ready = deferred();
    useFormatStore.setState({ pxtoneFileData: new ArrayBuffer(1) } as never);
    const e = Object.assign(Object.create(PxtoneKeyEngine.prototype) as Pick<PxtoneKeyEngine, 'noteOn' | 'noteOff'>, { key: 0, workletNode: null, ready: () => ready.promise });
    return {
      attack: () => e.noteOn(0, 49, 64), release: () => e.noteOff(),
      finish: () => { fields(e).workletNode = worklet(hear); ready.resolve(); }, fail: () => ready.reject(new Error('no engine')),
    };
  },
  AmigaHybridKeyEngine: (hear) => {
    const wasm = deferred<object>();
    hybridWasm.ready = wasm.promise;
    useFormatStore.setState({ amigaHybridFileData: new ArrayBuffer(1) } as never);
    const e = Object.assign(Object.create(AmigaHybridKeyEngine.prototype) as Pick<AmigaHybridKeyEngine, 'noteOn' | 'noteOff'>, {
      sounding: new Set(), attacks: new Map(), file: null, patches: '', unfollow: [() => {}], workletNode: worklet(hear), ready: async () => {},
    });
    return {
      attack: () => e.noteOn(0, 49, 64), release: () => e.noteOff(),
      finish: () => wasm.resolve({}), fail: () => wasm.reject(new Error('no wasm')),
    };
  },
  'a config keyboard copy': (hear) => {
    const file = deferred<{ data: ArrayBuffer }>();
    const e = { previewLoad() {}, noteOff: () => hear('noteOff') };
    instruments.list = [{ id: 1, synthType: 'JxsSynth' }];
    const copy = { engine: e, songData: () => null, songInstrument: 0, instrumentId: 1, synthType: 'JxsSynth', withConfig: (i: object) => i, params: () => ({}), exporter: async () => () => file.promise };
    return {
      attack: () => playOnKeyboardCopy(copy as never, () => hear('noteOn')), release: () => releaseOnKeyboardCopy(e),
      finish: () => file.resolve({ data: new ArrayBuffer(1) }),
    };
  },
  'ToneEngine: an AU bridge key': (hear) => {
    const connected = deferred();
    kontakt.state = { bridgeStatus: 'disconnected', connect: () => connected.promise, noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff') };
    const e = tone({});
    const config = { id: 1, synthType: 'Kontakt' } as never;
    return {
      attack: () => e.triggerNoteAttack(1, 'C4', 0, 1, config), release: () => e.triggerNoteRelease(1, 'C4', 0, config),
      finish: () => { kontakt.state.bridgeStatus = 'ready'; connected.resolve(); }, fail: () => connected.reject(new Error('no bridge')),
    };
  },
  'ToneEngine: a key on a decoding sample': (hear) => {
    const decoded = deferred();
    const e = tone({
      instrumentLoadingPromises: { get: () => decoded.promise },
      getInstrument: () => ({ triggerRelease: () => hear('noteOff') }),
      triggerNoteAttack: () => hear('noteOn'),
    });
    const config = { id: 1, synthType: 'Synth' } as never;
    const retry = fields(e).retryAfterLoad as (...a: unknown[]) => boolean;
    return {
      attack: () => { retry.call(e, 1, 1, 'C4', 1, config, true); }, release: () => e.triggerNoteRelease(1, 'C4', 0, config),
      finish: () => decoded.resolve(),
    };
  },
};

/** ToneEngine without its constructor, which needs a real audio context. */
function tone(over: Fields): ToneEngine {
  return Object.assign(Object.create(ToneEngine.prototype) as object, {
    getInstrumentKey: () => 1, instrumentSynthTypes: new Map(), bridgeSlots: new Map(), kontaktChannelNotes: new Map(),
    _kontaktStore: null, getSafeTime: (time: number) => time, bridgeAttack: null, retryingAttack: new Map(), liveVoiceAllocation: new Map(), instruments: new Map(), ...over,
  }) as unknown as ToneEngine;
}

/** The MAME chips: the real key methods run, only the chip and its register writes are stubbed. */
for (const [name, cls, make, load] of [
  ['VFXSynth', VFXSynth, () => new VFXSynth(), 'doInit'],
  ['MU2000Synth', MU2000Synth, () => new MU2000Synth(), 'doInit'],
  ['MAMESynth', MAMESynth, () => new MAMESynth({ type: 'vfx' } as never), 'initEngine'],
] as const) {
  RIGS[name] = (hear) => {
    const loaded = deferred();
    engine(MAMEEngine, { scheduleAt: (_h: number, _t: number, run: () => void) => run(), cancelScheduled() {} });
    stub(cls, load, function () { this.initInProgress = true; return loaded.promise; });
    stub(cls, 'keyOn', () => hear('noteOn'));
    stub(cls, 'keyOff', () => hear('noteOff'));
    const s = make();
    if ('init' in s) void s.init().catch(() => {});
    return {
      attack: () => { s.triggerAttack('C4'); }, release: () => { s.triggerRelease('C4'); },
      finish: () => { Object.assign(fields(s), { isInitialized: true, loaded: true, romLoaded: true, handle: 1, initInProgress: false }); loaded.resolve(); },
      fail: () => { fields(s).initInProgress = false; loaded.reject(new Error('no chip')); },
    };
  };
}

type Cls = { prototype: object; new (config?: object): object };
const classOf = (mod: object, method: string) =>
  Object.values(mod).find((v): v is Cls => typeof v === 'function' && method in ((v as Cls).prototype ?? {}))!;
const label = (path: string) => path.split('/').at(-1)!.replace('.ts', '');

/** Synths that queue notes until their worklet answers. */
const queued = import.meta.glob<object>('../{tulle,vl1,atek303,braids,mda-epiano,setbfree,monk,mda-dx10,aeolus,sfizz,fm1dub,bass303,dubplate,tal-noizemaker,plaits,loafbreaker,mda-jx10,synthv1,lace,dfd-acid,elements,kwasub,fm1amb,rings,zynaddsubfx,minitone303,chordism,lemus,raffo,monique,amsynth,d50}/*Synth.ts', { eager: true });
for (const [path, mod] of Object.entries(queued)) {
  const Synth = classOf(mod, 'triggerAttack');
  if (Synth) RIGS[label(path)] = (hear) => ({ ...ownNode(() => {
    const s = new Synth();
    if (s instanceof SynthV1Engine) void s.init(); // its factory starts it, not its constructor
    return s;
  })(hear), fail: undefined });
}

/**
 * Packaged synths, made as the registry makes them. TinySynth has no worklet to listen to:
 * src/packages/tiny-synth/__tests__/waitingKey.test.ts. One that needs the user's ROM files is silent here; its own tests cover it.
 */
const PACKAGES_HERE = SynthRegistry.packages().filter((p) => p.id !== 'TinySynth' && !p.rom);
for (const { id, create } of PACKAGES_HERE) {
  RIGS[id] = (hear) => ({ ...ownNode(() => create({ id: 1, synthType: id } as InstrumentConfig))(hear), fail: undefined });
}

/** Engines that post a key straight to their worklet. */
const direct = import.meta.glob<object>('../{jxs/JxsEngine,protrekkr/ProTrekkrEngine,startrekker-am/StartrekkerAMEngine,quadracomposer/QuadraComposerEngine,soundfx/SoundFxEngine,ma/MaEngine,pumatracker/PumaTrackerEngine,geonkick/GeonkickEngine,sonic-arranger/SonicArrangerEngine,digmug/DigMugEngine,deltamusic1/DeltaMusic1Engine,deltamusic2/DeltaMusic2Engine,instereo1/InStereo1Engine,instereo2/InStereo2Engine,sidmon1/SidMon1ReplayerEngine,sidmon2/Sd2Engine}.ts', { eager: true });
/** Engines that load a template module for the first key. */
const template = import.meta.glob<object>('../{voodoo/VoodooEngine,axs/AxsEngine,synthesis/SynthesisEngine,t0ast/T0astEngine,soundcontrol/SoundControlEngine,monotone/MonotoneEngine,buz/BuzEngine,soundfactory/SoundFactory2Engine,ronklaren/RonKlarenEngine,berotracker/BeRoTrackerEngine,activisionpro/ActivisionProEngine,facethemusic/FaceTheMusicEngine}.ts', { eager: true });
type Engine = Record<'noteOn' | 'noteOff' | 'triggerNote' | 'releaseNote', (a: number, b?: number, c?: number) => void>;
for (const [path, mod] of [...Object.entries(direct), ...Object.entries(template)]) {
  const cls = classOf(mod, 'getWorkletNode');
  RIGS[label(path)] = (hear) => {
    const loaded = deferred();
    const e = Object.assign(Object.create(cls.prototype) as Engine, {
      workletNode: path in template ? worklet(hear) : null, _initPromise: loaded.promise, _resolveInit: () => {},
      _keyGen: 0, _keyModule: loaded.promise, _keySource: null, _hasModule: false, _attack: null, keys: new InstrumentKeys('test'),
    });
    return {
      attack: () => { if (e.triggerNote) e.triggerNote(60); else e.noteOn(1, 428, 64); },
      release: () => { if (e.releaseNote) e.releaseNote(60); else e.noteOff(0); },
      finish: () => { e.workletNode ??= worklet(hear); e._resolveInit = null as never; loaded.resolve(); },
      fail: () => loaded.reject(new Error('no engine')),
    };
  };
}

const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('a key on a synth that still loads', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    created = null;
    instruments.list = null;
  });

  async function play(name: string, tap: boolean, end: (rig: Rig) => void): Promise<string[]> {
    const { heard, hear } = recorder();
    const rig = RIGS[name]!(hear);
    await settle();
    heard.length = 0; // what a synth sends while it is built
    rig.attack();
    if (tap) rig.release();
    await settle();
    end(rig);
    await settle(40);
    return heard;
  }

  // Less TinySynth, which has no worklet.
  it('covers every class of the audit', () => expect(Object.keys(RIGS).length).toBe(33 + 16 + 12 + 12 + PACKAGES_HERE.length));

  it.each(Object.keys(RIGS))('%s: a held key sounds once the synth is ready', async (name) => {
    expect(await play(name, false, (rig) => rig.finish())).toEqual(['on']);
  });

  it.each(Object.keys(RIGS))('%s: a tapped key sounds, then ends', async (name) => {
    expect(await play(name, true, (rig) => rig.finish())).toEqual(['on', 'off']);
  });

  it.each(Object.keys(RIGS).filter((name) => RIGS[name]!(() => {}).fail))('%s: a start that fails plays nothing', async (name) => {
    expect(await play(name, false, (rig) => rig.fail!())).not.toContain('on');
  });

  it.each(['MAMESWP30', 'MAMERSA'])('the release of %s names its note, not the time', (id) => {
    const triggerRelease = vi.fn();
    SynthRegistry.get(id)!.onTriggerRelease!({ triggerRelease } as never, 'C4', 2, {} as never);
    expect(triggerRelease).toHaveBeenCalledWith('C4', 2);
  });

  it('a song note does not play late when the AU bridge connects after it', async () => {
    const heard: string[] = [];
    const connected = deferred();
    kontakt.state = { bridgeStatus: 'disconnected', connect: () => connected.promise, noteOn: () => heard.push('on'), noteOff() {} };
    tone({}).triggerNoteAttack(1, 'C4', 0, 1, { id: 1, synthType: 'Kontakt' } as never, 428);
    await settle();
    kontakt.state.bridgeStatus = 'ready';
    connected.resolve();
    await settle();
    expect(heard).toEqual([]);
  });
});
