/**
 * A key tapped while its synth was still loading hung: the attack waited for the voice, the release (or the panic
 * releaseAll) went out at once and hit nothing, then the note started with no one left to end it. Each row taps a key
 * before the synth is ready and then lets it finish: the engine must hear the attack first and the end after it.
 * Siblings that already waited: firstKeyWaitsForTheVoice.test.ts.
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
const bridge = vi.hoisted(() => ({ next: null as unknown }));
vi.mock('@engine/vstbridge/vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: async () => ({ wasmBinary: new ArrayBuffer(1), jsCode: '' }),
  createVSTBridgeNode: () => bridge.next,
}));
const gt = vi.hoisted(() => ({ start: null as unknown }));
vi.mock('@engine/gtultra/startGTUltraEngine', () => ({ startGTUltraEngine: () => gt.start }));

import { useFormatStore } from '@/stores/useFormatStore';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { BuzzmachineEngine, BuzzmachineType } from '@/engine/buzzmachines/BuzzmachineEngine';
import { BuzzmachineGenerator } from '@/engine/buzzmachines/BuzzmachineGenerator';
import { CalfMonoSynthImpl } from '@/engine/calf-mono/CalfMonoSynth';
import { D50Synth } from '@/engine/d50/D50Synth';
import { MAMEEngine } from '@/engine/MAMEEngine';
import { DavidWhittakerEngine } from '@/engine/davidwhittaker/DavidWhittakerEngine';
import { DavidWhittakerSynth } from '@/engine/davidwhittaker/DavidWhittakerSynth';
import { DECtalkSynth } from '@/engine/dectalk/DECtalkSynth';
import { FuturePlayerEngine } from '@/engine/futureplayer/FuturePlayerEngine';
import { FuturePlayerSynth } from '@/engine/futureplayer/FuturePlayerSynth';
import { GTUltraSynth } from '@/engine/gtultra/GTUltraSynth';
import { HippelStEngine } from '@/engine/hippelst/HippelStEngine';
import { HippelStSynth } from '@/engine/hippelst/HippelStSynth';
import { JamCrackerEngine } from '@/engine/jamcracker/JamCrackerEngine';
import { JamCrackerSynth } from '@/engine/jamcracker/JamCrackerSynth';
import { MusicLineEngine } from '@/engine/musicline/MusicLineEngine';
import { MusicLineSynth } from '@/engine/musicline/MusicLineSynth';
import { RdPianoSynth } from '@/engine/rdpiano/RdPianoSynth';
import { SAMSynth } from '@/engine/sam/SAMSynth';
import { SidMonEngine } from '@/engine/sidmon/SidMonEngine';
import { SidMonSynth } from '@/engine/sidmon/SidMonSynth';
import { Sd2Engine } from '@/engine/sidmon2/Sd2Engine';
import { SteveTurnerEngine } from '@/engine/steveturner/SteveTurnerEngine';
import { SteveTurnerSynth } from '@/engine/steveturner/SteveTurnerSynth';
import { V2SpeechSynth } from '@/engine/v2/V2SpeechSynth';
import { V2Synth } from '@/engine/v2/V2Synth';
import { VibeHostSynth } from '@/engine/vibe/VibeHostSynth';
import { VSTBridgeSynth } from '@/engine/vstbridge/VSTBridgeSynth';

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
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
const fields = (o: object) => o as unknown as Fields;
/** Replaces a private method of a class for one test. */
const stub = (cls: { prototype: object }, name: string, body: (this: Fields, ...args: never[]) => unknown) =>
  vi.spyOn(cls.prototype as unknown as Record<string, () => unknown>, name).mockImplementation(body as never);
const engine = (cls: { getInstance(): unknown }, methods: object) =>
  vi.spyOn(cls, 'getInstance').mockReturnValue({ output: node(), ready: async () => {}, ...methods });

interface Port { onmessage: ((e: { data: Fields }) => void) | null; postMessage(m: { type: string }): void }
const worklet = (hear: Hear) => ({
  port: { onmessage: null, postMessage: (m) => hear(m.type) } as Port, context: { currentTime: 0 }, connect() {}, disconnect() {},
});
/** The node a synth creates itself, and who listens to it. */
let created: ReturnType<typeof worklet> | null = null;
let listener: Hear = () => {};
vi.stubGlobal('AudioWorkletNode', function () { return (created = worklet((t) => listener(t))); });
vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(1), text: async () => '' }));
const workletSays = (type: string) => created!.port.onmessage!({ data: { type } });

interface Keys { triggerAttack(note: string): unknown; triggerRelease(note: string): unknown; releaseAll?(): void }
interface Rig { synth: Keys; finish(): void }

/** The speech synths render their text first: `ready` ends that render, `_startSource` / `_stopSource` are what is heard. */
function speech(cls: { prototype: object }, make: () => object, hear: Hear): Rig {
  const render = deferred();
  stub(cls, '_render', () => render.promise);
  stub(cls, '_startSource', function () { this._isPlaying = true; hear('noteOn'); });
  stub(cls, '_stopSource', () => hear('stop'));
  const s = make();
  return { synth: s as Keys, finish: () => { fields(s)._buffer = {}; render.resolve(); } };
}

const RIGS: Record<string, (hear: Hear) => Rig> = {
  VibeHostSynth: (hear) => {
    stub(VibeHostSynth, 'init', async () => {});
    const s = new VibeHostSynth();
    fields(s)._worklet = worklet(hear);
    return { synth: s, finish: () => (fields(s).onMessage as (m: object) => void).call(s, { type: 'ready', params: [] }) };
  },
  RdPianoSynth: (hear) => {
    listener = hear;
    stub(RdPianoSynth, 'selectPatch', async () => {});
    return { synth: new RdPianoSynth(), finish: () => workletSays('ready') };
  },
  V2Synth: (hear) => {
    listener = hear;
    return { synth: new V2Synth(), finish: () => workletSays('ready') };
  },
  VSTBridgeSynth: (hear) => {
    const ready = deferred();
    const workletNode = worklet((type) => {
      hear(type);
      if (type === 'getParams') workletNode.port.onmessage!({ data: { type: 'params', params: [] } });
    });
    bridge.next = { workletNode, readyPromise: ready.promise };
    return { synth: new VSTBridgeSynth({ id: 'test' } as never), finish: () => ready.resolve() };
  },
  FuturePlayerSynth: (hear) => {
    const loaded = deferred();
    engine(FuturePlayerEngine, { noteOff: () => hear('noteOff') });
    stub(FuturePlayerSynth, 'standaloneKey', () => loaded.promise.then(() => hear('noteOn')));
    const s = new FuturePlayerSynth();
    s.setStandaloneConfig({} as never);
    return { synth: s, finish: () => loaded.resolve() };
  },
  JamCrackerSynth: (hear) => {
    const loaded = deferred();
    engine(JamCrackerEngine, { noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff') });
    stub(JamCrackerSynth, 'loadPreview', () => loaded.promise);
    return { synth: new JamCrackerSynth(), finish: () => loaded.resolve() };
  },
  HippelStSynth: (hear) => {
    const image = deferred<ArrayBuffer>();
    engine(HippelStEngine, { keyLoad: async () => {}, keyNote: () => hear('noteOn'), keyOff: () => hear('noteOff') });
    stub(HippelStSynth, 'image', () => image.promise);
    return { synth: new HippelStSynth(), finish: () => image.resolve(new ArrayBuffer(1)) };
  },
  SteveTurnerSynth: (hear) => {
    const loaded = deferred();
    useFormatStore.setState({ steveTurnerFileData: new ArrayBuffer(1) });
    vi.spyOn(SteveTurnerEngine, 'hasInstance').mockReturnValue(true);
    engine(SteveTurnerEngine, { loadPreviewModule: () => loaded.promise, noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff') });
    return { synth: new SteveTurnerSynth(), finish: () => loaded.resolve() };
  },
  GTUltraSynth: (hear) => {
    const started = deferred<unknown>();
    gt.start = started.promise;
    const e = { jamNoteOn: () => hear('noteOn'), jamNoteOff: () => hear('noteOff'), cancelJamNotes() {}, setVoiceBend() {} };
    // Built without its constructor, which needs Tone's real audio context.
    const s = Object.assign(Object.create(GTUltraSynth.prototype) as object, {
      output: node(), _instrumentIndex: 1, _lastChannel: -1, _note: 60, _attack: null,
    }) as unknown as GTUltraSynth;
    return { synth: s, finish: () => { useGTUltraStore.setState({ engine: e as never }); started.resolve(e); } };
  },
  SidMonSynth: (hear) => {
    const ready = deferred();
    engine(SidMonEngine, {});
    engine(Sd2Engine, { ready: () => ready.promise, noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff') });
    const s = new SidMonSynth();
    s.setSongSlot(1);
    return { synth: s, finish: () => ready.resolve() };
  },
  SAMSynth: (hear) => speech(SAMSynth, () => new SAMSynth({ singmode: true } as never), hear),
  V2SpeechSynth: (hear) => speech(V2SpeechSynth, () => new V2SpeechSynth({ singMode: true }), hear),
  D50Synth: (hear) => {
    const roms = deferred();
    engine(MAMEEngine, { scheduleAt: (_h: number, _t: number, run: () => void) => run(), cancelScheduled() {} });
    stub(D50Synth, 'init', () => roms.promise);
    stub(D50Synth, 'keyOn', function () { Object.assign((this.voices as Fields[])[0]!, { active: true, note: 60 }); hear('noteOn'); });
    stub(D50Synth, 'keyOff', () => hear('noteOff'));
    const s = new D50Synth();
    fields(s).initPromise = roms.promise;
    return { synth: s, finish: () => { Object.assign(fields(s), { isInitialized: true, romLoaded: true, handle: 1 }); roms.resolve(); } };
  },
};

/** Their single release waited already (or is none by design); only the panic ran ahead of the key. */
const PANIC_ONLY: Record<string, (hear: Hear) => Rig> = {
  DECtalkSynth: (hear) => speech(DECtalkSynth, () => new DECtalkSynth(), hear),
  DavidWhittakerSynth: (hear) => {
    const loaded = deferred();
    engine(DavidWhittakerEngine, { noteOn: () => hear('noteOn'), noteOff: () => hear('noteOff') });
    stub(DavidWhittakerSynth, 'loadModule', () => loaded.promise);
    const s = new DavidWhittakerSynth();
    fields(s).sampleIndex = 0;
    return { synth: s, finish: () => loaded.resolve() };
  },
  MusicLineSynth: (hear) => {
    const loaded = deferred();
    engine(MusicLineEngine, { ensurePreview: () => loaded.promise, previewNoteOn: () => hear('noteOn'), previewStop: () => hear('stop'), stop() {} });
    return { synth: new MusicLineSynth(), finish: () => loaded.resolve() };
  },
  CalfMonoSynth: (hear) => {
    const init = deferred();
    stub(CalfMonoSynthImpl, '_doInit', () => init.promise);
    const s = new CalfMonoSynthImpl();
    Object.assign(fields(s), { _initPromise: init.promise, node: worklet(hear), ready: false });
    return {
      synth: { triggerAttack: (n) => s.triggerAttack(n), triggerRelease: (n) => s.triggerRelease(n), releaseAll: () => s.allNotesOff() },
      finish: () => { fields(s).ready = true; init.resolve(); },
    };
  },
  BuzzmachineGenerator: (hear) => {
    const init = deferred();
    engine(BuzzmachineEngine, { init: () => init.promise, createMachineNode: async () => worklet(hear), setParameter() {}, stop: () => hear('stop') });
    return { synth: new BuzzmachineGenerator(Object.values(BuzzmachineType)[0] as never) as unknown as Keys, finish: () => init.resolve() };
  },
};
const PANIC = { ...RIGS, ...PANIC_ONLY };

// Longer than the 80 ms fade the speech synths end a note with.
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('a key tapped before the synth is ready', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    created = null;
    useGTUltraStore.setState({ engine: null });
    useFormatStore.setState({ steveTurnerFileData: null });
  });

  it.each(Object.keys(RIGS))('%s: the engine hears the attack, then the release', async (name) => {
    const { heard, hear } = recorder();
    const rig = RIGS[name]!(hear);
    await settle();
    heard.length = 0; // what a synth sends while it is built
    rig.synth.triggerAttack('C-4');
    rig.synth.triggerRelease('C-4');
    await settle();
    rig.finish();
    await settle(120);
    expect(heard).toEqual(['on', 'off']);
  });

  it.each(Object.keys(PANIC))('%s: releaseAll leaves no note sounding', async (name) => {
    const { heard, hear } = recorder();
    const rig = PANIC[name]!(hear);
    await settle();
    heard.length = 0;
    rig.synth.triggerAttack('C-4');
    // Same choice as ToneEngine.releaseAll for a class without its own releaseAll.
    if (rig.synth.releaseAll) rig.synth.releaseAll();
    else (rig.synth.triggerRelease as () => unknown).call(rig.synth);
    await settle();
    rig.finish();
    await settle(120);
    expect(heard.at(-1), heard.join(' ')).not.toBe('on');
  });
});
