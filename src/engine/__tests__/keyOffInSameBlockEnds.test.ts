/**
 * A key let go while its synth loads reaches the worklet as noteOn and noteOff with no rendered sample between them.
 * PxTone lost that noteOff and the note held for hours. Each row runs the synth's own class against its real worklet and
 * WASM: after such a tap the output must end up as quiet as after a key held for half a second.
 * What the classes send: firstKeyOnALoadingSynthSounds.test.ts.
 * Not here: VFX, MU2000 and the MAME chips (need ROMs), Kontakt (native bridge), ToneEngine's retry (no worklet), Music
 * Assembler and PumaTracker (the loaded song sounds under the key, so a tail proves nothing).
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve, dirname } from 'node:path';
import { ROOT, inlineWorkletImports, loadSharedWorkletScripts, songBuffer } from './workletHarness';

const SR = 48000, BLOCK = 128, AUDIBLE = 1e-3, QUIET = 1e-4;
const audio = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()), getDevilboxAudioContext: () => audio.ctx, audioNow: () => (audio.ctx as { currentTime: number }).currentTime,
}));

import type { InstrumentConfig } from '@typedefs/instrument';
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { useFormatStore } from '@/stores/useFormatStore';
import { registerTrackerStore } from '@/stores/storeAccess';

registerTrackerStore({ getState: () => ({ patterns: [], patternOrder: [] }) });

type Msg = Record<string, unknown>;
interface Port { onmessage: ((e: { data: Msg }) => void) | null; postMessage(m: Msg): void; start(): void; close(): void }
interface Processor { port: Port; process(i: Float32Array[][], o: Float32Array[][], p: object): boolean }
interface HostNode { proc: Processor; outs: number[] }

// A loader without WorkerGlobalScope asks for the file by its path on disk.
const publicFile = (url: string) => String(url).startsWith(ROOT) ? String(url) : resolve(ROOT, 'public', decodeURIComponent(String(url).replace(/^https?:\/\/[^/]*/, '').replace(/[?#].*$/, '')).replace(/^\.?\/+/, ''));
const settle = (ms = 5) => new Promise((r) => setTimeout(r, ms));
let clock = 0;                                             // frames rendered
let nodes: HostNode[] = [];
let errors: string[] = [];
const processors = new Map<string, new (o: object) => Processor>();
let workletPort: Port | null = null;                       // the port the processor under construction takes

const newPort = (post: (m: Msg) => void): Port => ({ onmessage: null, postMessage: post, start() {}, close() {} });
/** A page port that also takes listeners (Calf Mono waits for its worklet with one). */
const withListeners = (port: Port): Port => {
  type Listener = (e: { data: Msg }) => void;
  const listeners = new Set<Listener>();
  let own: Listener | null = null;
  return Object.defineProperty(Object.assign(port, {
    addEventListener: (_type: string, l: Listener) => { listeners.add(l); }, removeEventListener: (_type: string, l: Listener) => { listeners.delete(l); },
  }), 'onmessage', { get: () => (e: { data: Msg }) => { own?.(e); for (const l of [...listeners]) l(e); }, set: (l: Listener | null) => { own = l; } });
};
let heard: string[] = [];                                  // the messages the worklets got

function addModule(url: string): void {
  const file = publicFile(url);
  const scope = {
    AudioWorkletProcessor: class { port = workletPort!; },
    registerProcessor: (name: string, cls: new (o: object) => Processor) => { processors.set(name, cls); },
    sampleRate: SR, get currentTime() { return clock / SR; }, get currentFrame() { return clock; },
  };
  const src = inlineWorkletImports(readFileSync(file, 'utf8'), relative(resolve(ROOT, 'public'), dirname(file)));
  new Function('scope', `with (scope) {\n${src}\n}`)(scope);
}

class FakeWorkletNode {
  port: Port;
  context = audio.ctx;
  parameters = new Map();
  constructor(_ctx: unknown, name: string, options: { outputChannelCount?: number[]; numberOfOutputs?: number; processorOptions?: object } = {}) {
    const own: Port = withListeners(newPort((data) => queueMicrotask(() => { heard.push(String(data?.type)); inner.onmessage?.({ data }); })));
    const inner: Port = newPort((data) => {
      if (data?.type === 'error') errors.push(String(data.message ?? data.error));
      queueMicrotask(() => own.onmessage?.({ data }));
    });
    this.port = own;
    workletPort = inner;
    const Cls = processors.get(name);
    if (!Cls) throw new Error(`no worklet processor ${name}`);
    const proc = new Cls({ processorOptions: {}, ...options });
    nodes.push({ proc, outs: options.outputChannelCount ?? Array.from({ length: options.numberOfOutputs ?? 1 }, () => 2) });
  }
  connect() {}
  disconnect() {}
}
vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
vi.stubGlobal('fetch', async (url: string) => {
  const file = publicFile(url), ok = existsSync(file);
  const bytes = () => { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
  return { ok, status: ok ? 200 : 404, arrayBuffer: async () => bytes(), text: async () => readFileSync(file, 'utf8'), json: async () => JSON.parse(readFileSync(file, 'utf8')) };
});
/** The glue on the page reads its wasm with a synchronous request once it sees no Node. */
vi.stubGlobal('XMLHttpRequest', class {
  status = 200; responseType = ''; response: ArrayBuffer | null = null; private url = '';
  open(_method: string, url: string) { this.url = url.replace(/^file:\/\//, ''); }
  send() { this.response = new Uint8Array(readFileSync(this.url)).buffer; }
});
loadSharedWorkletScripts();

const param = () => ({ value: 1, setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {} });
/** A context whose nodes only take connections; a new one per render, so every engine starts from nothing. */
function freshContext(): void {
  const node = () => ({ gain: param(), pan: param(), frequency: param(), Q: param(), offset: param(), delayTime: param(), context: audio.ctx, connect() {}, disconnect() {}, start() {}, stop() {} });
  const base = { get currentTime() { return clock / SR; }, sampleRate: SR, state: 'running', audioWorklet: { addModule: async (u: string) => addModule(u) }, addEventListener() {}, removeEventListener() {} };
  audio.ctx = new Proxy(base, { get: (t, k) => (k in t ? Reflect.get(t, k) : typeof k === 'string' && k.startsWith('create') ? node : undefined) });
  clock = 0; nodes = []; errors = [];
}

/** Peak of `seconds` of everything the worklets put out. */
function render(seconds: number): number {
  let peak = 0;
  for (let n = Math.round((seconds * SR) / BLOCK); n > 0; n--) {
    for (const { proc, outs } of nodes) {
      const o = outs.map((ch) => Array.from({ length: ch }, () => new Float32Array(BLOCK)));
      proc.process([[]], o, {});
      for (const ch of o.flat()) for (const v of ch) { if (Number.isNaN(v)) throw new Error('NaN in the output'); peak = Math.max(peak, Math.abs(v)); }
    }
    clock += BLOCK;
  }
  return peak;
}

interface Key { attack(): void; release(): void; /** The message that starts the key; default noteOn. */ on?: string; /** Loaded as far as the first key needs; absent: the key waits for the load itself. */ ready?(): Promise<unknown> }
type MakeKey = () => Key | Promise<Key>;
type Keys = Record<'triggerAttack' | 'triggerRelease' | 'noteOn' | 'noteOff' | 'init' | 'ensureInitialized', ((...a: unknown[]) => unknown) | undefined>;

const KEY_ENDS = /noteOff|stop|allNotesOff/;
const until = async (test: () => boolean, ms = 6000) => { for (const end = Date.now() + ms; !test() && Date.now() < end;) await settle(10); };
async function play(make: MakeKey, how: 'tap' | 'half a second' | 'down'): Promise<{ sound: number; tail: number }> {
  const tap = how === 'tap';
  freshContext();
  const key = await make();
  await key.ready?.();
  await settle(20);
  heard = [];
  key.attack();
  if (tap) key.release();
  const started = () => heard.lastIndexOf(key.on ?? 'noteOn');
  await until(() => started() >= 0 && (!tap || heard.slice(started()).some((t) => KEY_ENDS.test(t))), 1500);
  await settle(30);
  if (tap) expect(heard.slice(started()).join(), 'the worklet hears the key end').toMatch(KEY_ENDS);
  if (tap) return { sound: render(2.5), tail: render(0.5) };
  const sound = render(0.5);
  if (sound <= AUDIBLE) return { sound, tail: 0 };
  if (how !== 'down') key.release();
  await settle(30);
  render(2.5);
  return { sound, tail: render(0.5) };
}

const ROWS: Record<string, MakeKey[]> = {};               // each entry: keys to try until one sounds
type Cls = { prototype: object; new (config?: unknown): object; getInstance?(): object };
const classes = (mod: object) => Object.values(mod).filter((v): v is Cls => typeof v === 'function' && !!(v as Cls).prototype);
const label = (path: string) => path.split('/').at(-1)!.replace('.ts', '');

// ── Synths: the class itself, a key while it loads ─────────────────────────────
const synthKey = (Synth: Cls, config: unknown, note?: unknown): MakeKey => madeKey(Synth.name, () => new Synth(config), note);
const madeKey = (name: string, make: () => object, note: unknown = 'C4'): MakeKey => () => {
  const s = make() as Keys;
  void s.init?.();
  return {
    attack: () => { if (s.triggerAttack) s.triggerAttack(note); else s.noteOn!(note); },
    release: () => { if (s.triggerRelease) s.triggerRelease(s.triggerRelease.length && name === 'PinkTromboneSynth' ? undefined : note); else s.noteOff!(note); },
  };
};
const synths = import.meta.glob<object>('../{tulle,atek303,braids,mda-epiano,setbfree,monk,mda-dx10,aeolus,sfizz,fm1dub,bass303,dubplate,tal-noizemaker,plaits,loafbreaker,mda-jx10,synthv1,lace,dfd-acid,elements,kwasub,fm1amb,rings,zynaddsubfx,minitone303,chordism,lemus,raffo,monique,amsynth,oidos,tunefish,pinktrombone,vl1,d50}/*Synth.ts', { eager: true });
for (const [path, mod] of Object.entries(synths)) {
  const Synth = classes(mod).find((c) => 'triggerAttack' in c.prototype || 'noteOn' in c.prototype);
  if (Synth) ROWS[label(path)] = ['C4', 'C3'].map((n) => synthKey(Synth, undefined, n));
}
// TinySynth has no worklet: src/packages/tiny-synth/__tests__/waitingKey.test.ts
// A package that needs the user's ROM files is silent here; its own tests cover its keys
for (const { id, create } of SynthRegistry.packages().filter((p) => p.id !== 'TinySynth' && !p.rom)) ROWS[id] = [madeKey(id, () => create({ id: 1, synthType: id } as InstrumentConfig))];
const wavesabre = import.meta.glob<object>('../wavesabre/WaveSabreSynth.ts', { eager: true });
for (const type of ['slaughter', 'falcon']) ROWS[`WaveSabreSynth ${type}`] = [synthKey((Object.values(wavesabre)[0] as { WaveSabreSynth: Cls }).WaveSabreSynth, type)];

// ── Song engines: a song's instruments on the engine's key voice ───────────────
type Engine = { ready?(): Promise<void>; previewLoad?(...b: ArrayBuffer[]): void; loadTune?(b: ArrayBuffer): Promise<void>; keyboardCopy?(b: ArrayBuffer): void; noteOn(...a: number[]): void; noteOff(): void; stop?(): void };
const engines = import.meta.glob<object>('../*/*Engine.ts');
const song = (p: string) => songBuffer(`public/data/songs/${p}`);
const PERIODS = [428, 214, 856], NOTES = [36, 48, 60, 24];
/** The keys to try: instruments 0..7 on each pitch. */
const tries = (pitches: number[]) => pitches.flatMap((p) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i, p]));
type Load = (e: Engine) => unknown;
function engine(path: string, pitches: number[], loads: Load | Load[], on = 'noteOn'): void {
  ROWS[label(path)] = [loads].flat().flatMap((load) => tries(pitches).map(([instrument, pitch]) => async () => {
    const mod = await engines[`../${path}.ts`]();
    const e = classes(mod).find((c) => typeof c.getInstance === 'function')!.getInstance!() as Engine;
    return { ready: async () => { await until(() => nodes.length > 0); await e.ready?.(); await load(e); }, attack: () => e.noteOn(instrument, pitch, 64), release: () => e.noteOff(), on };
  }));
}
const preview = (...files: string[]): Load => (e) => e.previewLoad!(...files.map(song));
const tune = (file: string): Load => async (e) => { await e.loadTune!(song(file)); e.stop?.(); };
const store = (state: Record<string, string>): Load => () => useFormatStore.setState(Object.fromEntries(Object.entries(state).map(([k, f]) => [k, song(f)])) as never);
const copy = (file: string): Load => async (e) => { e.keyboardCopy!(song(file)); await settle(50); };
const template: Load = () => {};

engine('jxs/JxsEngine', NOTES, preview('jaytrax/popcorn.jxs'));
engine('protrekkr/ProTrekkrEngine', NOTES, preview('protrekkr/primitive.ptk'));
engine('startrekker-am/StartrekkerAMEngine', PERIODS, preview('startrekker-am/amsyntdemo.mod', 'startrekker-am/amsyntdemo.mod.nt'));
engine('sonic-arranger/SonicArrangerEngine', NOTES, [preview('sonic-arranger/almighty.sa'), preview('sonic-arranger/mega end.sa')]);
engine('digmug/DigMugEngine', NOTES, preview('digital-mugician/believe.dmu'));
engine('deltamusic1/DeltaMusic1Engine', NOTES, preview('delta-music/crusaders1.dm'));
engine('deltamusic2/DeltaMusic2Engine', NOTES, preview('delta-music-2/anthrox_intro.dm2'));
engine('instereo1/InStereo1Engine', NOTES, preview('instereo!/fantasi8.is'));
engine('instereo2/InStereo2Engine', NOTES, preview('instereo!-2.0/spaceflight.is20'));
engine('quadracomposer/QuadraComposerEngine', PERIODS, tune('quadra-composer/synth_corn.emod'));
engine('soundfx/SoundFxEngine', PERIODS, tune('soundfx/batdance.sfx'));
engine('sidmon1/SidMon1ReplayerEngine', NOTES, tune('sidmon-1/anarchy.sid1'));
engine('sidmon2/Sd2Engine', NOTES, copy('sidmon-2/bruno_time.sid2'));
for (const path of ['voodoo/VoodooEngine', 'axs/AxsEngine', 'synthesis/SynthesisEngine', 't0ast/T0astEngine', 'soundcontrol/SoundControlEngine', 'monotone/MonotoneEngine', 'buz/BuzEngine',
  'soundfactory/SoundFactory2Engine', 'ronklaren/RonKlarenEngine', 'berotracker/BeRoTrackerEngine', 'activisionpro/ActivisionProEngine', 'facethemusic/FaceTheMusicEngine']) engine(path, PERIODS, template);
engine('amigahybrid/AmigaHybridKeyEngine', NOTES, store({ amigaHybridFileData: 'amiga-hybrid/test-song.hyb' }));
engine('aylet/AyletKeyEngine', NOTES, store({ ayFileData: 'ay-strc/mega mix 1.strc' }), 'loadModule');
engine('cpsycle/CpsycleKeyEngine', NOTES, [store({ psycleFileData: 'psycle/8bit05.psy' }), store({ psycleFileData: 'psycle/acidate.psy' })], 'loadModule');
engine('eupmini/EupminiKeyEngine', NOTES, store({ eupFileData: 'euphony/Requiem/REQUIEM.eup', eupFmBankData: 'euphony/Requiem/fmp.fmb' }), 'loadModule');
engine('musicmaker/MusicMakerKeyEngine', NOTES, store({ musicMakerFileData: 'music-maker-4v/easystyleofmsx.mm4' }), 'loadModule');
engine('organya/OrganyaKeyEngine', NOTES, store({ organyaFileData: 'organya/obj0640-1.org' }), 'loadModule');
engine('robhubbardst/RobHubbardSTKeyEngine', NOTES, store({ nuadeFileData: 'rob-hubbard-st/battleships.rho' }), 'loadModule');
engine('stonetracker/StoneTrackerKeyEngine', NOTES, store({ stoneTrackerFileData: 'stonetracker/hypnosphere.spm', stoneTrackerSampleData: 'stonetracker/hypnosphere.sps' }), 'loadModule');
engine('tfm/TFMKeyEngine', NOTES, store({ tfmFileData: 'tfm-music-maker/rainstorm.tfe' }), 'loadModule');
engine('berotracker/BeRoTrackerKeyEngine', NOTES, store({ beRoTrackerFileData: 'berotracker/wonderful-dream-landscapes.brt' }));
engine('t0ast/T0astKeyEngine', NOTES, store({ t0astFileData: 't0ast/BeRo - popcorn.t0ast' }));
engine('pxtone/PxtoneKeyEngine', NOTES, store({ pxtoneFileData: 'piston-collage/obj1263-1.ptcop' }));

ROWS.GeonkickEngine = [async () => {
  const { GeonkickEngine } = await import('@/engine/geonkick/GeonkickEngine');
  const e = new GeonkickEngine();
  return { ready: () => e.ready(), attack: () => e.triggerNote(60), release: () => e.releaseNote(60) };
}];
ROWS.SawteethSynth = [0, 1, 2, 3].map((instrument) => async () => {
  const { SawteethSynth } = await import('@/engine/sawteeth/SawteethSynth');
  useFormatStore.setState({ sawteethFileData: song('sawteeth/okolaNUKE.st') } as never);
  const s = new SawteethSynth(instrument);
  return { attack: () => { s.triggerAttack('C4'); }, release: () => { s.triggerRelease('C4'); } };
});

describe('a key let go before the first rendered sample', () => {
  // An emscripten factory looks for its host when it is called: a worklet and a page have no Node in sight.
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  beforeEach(() => { Object.defineProperty(process, 'versions', { value: {}, configurable: true }); });
  afterEach(() => { Object.defineProperty(process, 'versions', versions); vi.restoreAllMocks(); });
  const report = process.env.KEYOFF_DEBUG;
  it.each(Object.keys(ROWS))('%s: ends like a key held for half a second', async (name) => {
    for (const m of ['log', 'warn', 'error', 'info'] as const) if (!report) vi.spyOn(console, m).mockImplementation(() => {});
    // A key that sounds as long as it is down and ends when let go shows a lost key off; a voice that ends by itself,
    // or rings on after its key, does not.
    let make: MakeKey | null = null, sustains = 0;
    for (const candidate of ROWS[name]) {
      const down = await play(candidate, 'down');
      if (down.sound > AUDIBLE) make ??= candidate;
      if (down.tail <= AUDIBLE) continue;
      if (!sustains) { make = candidate; sustains = down.tail; }
      if ((await play(candidate, 'half a second')).tail < down.tail / 2) { make = candidate; sustains = down.tail; break; }
    }
    const heardBySilent = heard.join();
    const held = make ? await play(make, 'half a second') : { sound: 0, tail: 0 };
    const tapped = make ? await play(make, 'tap') : null;
    if (report) process.stdout.write(`ROW ${name} down ${sustains.toFixed(4)} held ${held.sound.toFixed(4)} tail ${held.tail.toFixed(5)} | tap ${tapped?.sound.toFixed(4)} tail ${tapped?.tail.toFixed(5)} ${errors.join()} ${make ? '' : heardBySilent}\n`);
    expect(make, `a held key sounds (${errors.join()})`).not.toBeNull();
    expect(tapped!.tail, 'the tail of the tapped key').toBeLessThanOrEqual(Math.max(QUIET, held.tail * 2));
  }, 120_000);
});

/** All Geonkick instruments shared one engine, which holds one kick: the last preset loaded played on all of them. */
describe('two Geonkick instruments', () => {
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  beforeEach(() => { Object.defineProperty(process, 'versions', { value: {}, configurable: true }); });
  afterEach(() => { Object.defineProperty(process, 'versions', versions); });
  const preset = (name: string) => JSON.parse(readFileSync(resolve(ROOT, `public/geonkick/presets/DSoS/${name}.gkick`), 'utf8')) as Record<string, unknown>;
  /** The mix of all nodes. */
  const mix = (seconds: number): Float32Array => {
    const out = new Float32Array(Math.round((seconds * SR) / BLOCK) * BLOCK);
    for (let at = 0; at < out.length; at += BLOCK, clock += BLOCK) for (const { proc } of nodes) {
      const o = [[new Float32Array(BLOCK), new Float32Array(BLOCK)]];
      proc.process([[]], o, {});
      o[0][0].forEach((v, i) => { out[at + i] += v; });
    }
    return out;
  };
  const difference = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

  it('each keep their own kick, and one that goes leaves the other playing', async () => {
    const { GeonkickSynth } = await import('@/engine/geonkick/GeonkickSynth');
    const { GeonkickEngine } = await import('@/engine/geonkick/GeonkickEngine');
    const make = async (id: number, name: string) => {
      const synth = new GeonkickSynth({ preset: preset(name) }, id);
      const before = heard.length;
      await until(() => heard.slice(before).includes('enableGroup'));
      await settle(50);
      return synth;
    };
    const hit = async (synth: { triggerAttack(n: string): void }) => { synth.triggerAttack('A4'); await settle(30); return mix(0.4); };
    freshContext();
    const alone = await hit(await make(1, 'Kick'));
    freshContext();
    const first = await make(1, 'Kick');
    const second = await make(2, 'Hi-Hat');
    const beside = await hit(first);
    const peak = alone.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    console.log(`[MEASURED] Geonkick kick alone peak ${peak.toFixed(3)}, difference beside a hi-hat instrument ${difference(alone, beside).toFixed(4)}`);
    expect(peak).toBeGreaterThan(AUDIBLE);
    expect(difference(alone, beside)).toBeLessThan(peak / 1000);
    expect(GeonkickEngine.ofInstrument(1)).not.toBe(GeonkickEngine.ofInstrument(2));
    second.dispose();
    expect(GeonkickEngine.ofInstrument(2)).toBeNull();
    expect(GeonkickEngine.ofInstrument(1)?.isDisposed).toBe(false);
  });
});

/**
 * Stop: ToneEngine.releaseAll calls releaseAll(now), or triggerRelease(undefined, now) on a class without it. Some classes
 * read that as a release of one note, and some worklets dropped it or let notes sent ahead start after it.
 */
describe('release-all on Stop', () => {
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  beforeEach(() => { Object.defineProperty(process, 'versions', { value: {}, configurable: true }); });
  afterEach(() => { Object.defineProperty(process, 'versions', versions); vi.restoreAllMocks(); });

  type Stoppable = { triggerAttack(n: string, t?: number, v?: number): void; triggerRelease(...a: unknown[]): void; releaseAll?(t?: number): void; setChannel?(c: number): void; setPatchRegisters?(r: number[]): void; packRegisters?(): number[] };
  const RUN: Record<string, () => Stoppable> = {};
  const more = import.meta.glob<object>('../{openwurli,opl3,dx7,fluidsynth,calf-mono}/*Synth.ts', { eager: true });
  for (const [path, mod] of [...Object.entries(synths), ...Object.entries(more)]) {
    const Synth = classes(mod).find((c) => 'triggerAttack' in c.prototype);
    if (Synth && !('releaseAll' in Synth.prototype && !/Raffo|AMSynth|OPL3/.test(path))) RUN[label(path)] = () => new Synth() as Stoppable;
  }
  RUN.WaveSabreSynth = () => new (Object.values(wavesabre)[0] as { WaveSabreSynth: Cls }).WaveSabreSynth('falcon') as Stoppable;

  const DX7_ROM = resolve(ROOT, 'public/roms/dx7/DX7-V1-8.OBJ');
  if (!existsSync(DX7_ROM)) delete RUN.DX7Synth;
  /** Seconds a firmware renders before it takes a key. */
  const BOOT: Record<string, number> = { DX7Synth: 4 };

  /** Classes without releaseAll that are not run here, and why. */
  const NOT_RUN: Record<string, string> = {
    ...Object.fromEntries(['ActivisionPro', 'Dss', 'FaceTheMusic', 'FredReplayer', 'FutureComposer', 'Gmc', 'Oktalyzer', 'QuadraComposer', 'SoundControl', 'SoundFactory2', 'SoundFx', 'Synthesis', 'Voodoo']
      .map((n) => [`${n}Synth`, 'triggerAttack does nothing'])),
    SuperColliderSynth: 'one voice, its release takes no note', SymphonieSynth: 'release stops the engine', ActionamicsSynth: 'release stops the engine',
    SteveTurnerSynth: 'one preview voice', SoundMonSynth: 'one preview voice',
    VSTBridgeSynth: 'needs a plugin descriptor', VibeHostSynth: 'needs a hosted plugin', GeonkickSynth: 'own test below', UpRoughTingSynth: 'own test below: a pad needs a sound', DX7Synth: 'needs the firmware ROM, which is not in the repository',
  };
  it('every synth without releaseAll is run here or named with its reason', () => {
    const sources = import.meta.glob<string>('../*/*Synth.ts', { eager: true, query: '?raw', import: 'default' });
    const without = Object.entries(sources).filter(([, src]) => /^ {2}(public |async )*triggerAttack\(/m.test(src) && !src.includes('releaseAll')).map(([path]) => label(path));
    expect(without.length).toBeGreaterThan(20);
    expect(without.filter((n) => !(n in RUN) && !(n in NOT_RUN))).toEqual([]);
  });

  const quiet = () => { if (!process.env.KEYOFF_DEBUG) for (const m of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, m).mockImplementation(() => {}); };
  const stop = (s: Stoppable, t: number) => { if (s.releaseAll) s.releaseAll(t); else s.triggerRelease(undefined, t); };
  /** Two held notes; `all`: a third just before the stop and a fourth 0.6 s ahead, then release-all. Otherwise the first and the third, each let go by its own release. */
  async function run(name: string, all: boolean): Promise<{ sound: number; next: number; tail: number }> {
    freshContext();
    heard = [];
    const s = RUN[name]();
    void (s as unknown as Keys).init?.();
    const key = (note: string, channel: number, time?: number) => {
      s.setChannel?.(channel);
      if (s.setChannel && s.packRegisters) s.setPatchRegisters?.(s.packRegisters());
      s.triggerAttack(note, time, 1);
    };
    key('C4', 0);
    await until(() => heard.some((t) => /noteOn/i.test(t)));
    await settle(50);
    if (BOOT[name]) { render(BOOT[name]); key('C4', 0); }
    if (all) key('G4', 1);
    await settle(30);
    const sound = render(0.3), now = clock / SR;
    if (all) { key('E4', 2, now + 0.005); key('C5', 3, now + 0.6); stop(s, now + 0.01); }
    else if (s.triggerRelease.length < 2) s.triggerRelease(now + 0.01);
    else {
      s.triggerRelease('C4', now + 0.01);
      key('E4', 2, now + 0.005);
      s.triggerRelease('E4', now + 0.01);
    }
    await settle(30);
    render(0.55);
    const next = render(0.6);
    render(2);
    return { sound, next, tail: render(0.5) };
  }
  it.each(Object.keys(RUN))('%s: no held note and no note sent ahead sounds on', async (name) => {
    quiet();
    const one = await run(name, false), all = await run(name, true);
    if (process.env.KEYOFF_DEBUG) process.stdout.write(`STOP ${name} one ${one.sound.toFixed(4)} ${one.next.toFixed(5)} ${one.tail.toFixed(5)} | all ${all.sound.toFixed(4)} ${all.next.toFixed(5)} ${all.tail.toFixed(5)} ${errors.join()}\n`);
    expect(all.sound, `the keys sound (${errors.join()})`).toBeGreaterThan(AUDIBLE);
    // Three notes were let go against one, so up to three times its release tail
    expect(all.next, 'after the stop, where the note sent ahead would start').toBeLessThanOrEqual(Math.max(QUIET, one.next * 3));
    expect(all.tail, 'three seconds after the stop').toBeLessThanOrEqual(Math.max(QUIET, one.tail * 3));
  }, 120_000);

  it('GeonkickSynth: a kick sent ahead does not start', async () => {
    quiet();
    const { GeonkickSynth } = await import('@/engine/geonkick/GeonkickSynth');
    freshContext();
    heard = [];
    const s = new GeonkickSynth({ preset: JSON.parse(readFileSync(resolve(ROOT, 'public/geonkick/presets/DSoS/Kick.gkick'), 'utf8')) as Record<string, unknown> }, 1);
    await until(() => heard.includes('enableGroup'));
    await settle(50);
    const peak = async (halt: boolean) => { const now = clock / SR; s.triggerAttack('A4', now + 0.3); if (halt) s.triggerRelease(undefined, now + 0.01); await settle(30); render(0.25); return render(1); };
    expect(await peak(false)).toBeGreaterThan(AUDIBLE);
    render(4);
    expect(await peak(true)).toBeLessThanOrEqual(QUIET);
  });

  // A loop from the hand runs on after its key, so a release of the notes alone does not end it.
  it.each([['Oneshot', 0], ['Key', 1], ['Legato', 2], ['Loop', 3]])('UpRoughTingSynth, %s pads: Stop ends the keys, the song note and the voice sample, and drops a note sent ahead', async (_name, playMode) => {
    quiet();
    const { UpRoughTingSynth } = await import('@/engine/upRoughTing/UpRoughTingSynth');
    const { TING_VOICE_EFFECTS, withTingVoiceEffect, withTingVoiceValue } = await import('@/engine/upRoughTing/upRoughTingVoice');
    // Ten seconds: longer than the test, so nothing ends by itself
    const pcm = Buffer.from(Int16Array.from({ length: SR * 10 }, (_, i) => Math.round(12000 * Math.sin((2 * Math.PI * 500 * i) / SR))).buffer).toString('base64');
    const pads = Object.fromEntries([24, 28, 31, 36].map((pad) => [pad, { sound: 1, playMode }]));
    let config: ConstructorParameters<typeof UpRoughTingSynth>[0] = { pad: pads, sounds: [{ number: 1, name: 'Tone', rate: SR, channels: 1, pcm }] };
    config = withTingVoiceEffect(config, 0, TING_VOICE_EFFECTS.findIndex((e) => e.name === 'SAMPLE'));
    for (const [key, value] of [['sound1', 1], ['playMode1', 2], ['loop1', 1]] as const) config = withTingVoiceValue(config, key, value);
    /** What one source gives by itself before the stop, and everything after it. */
    const peaks = async (start: (s: InstanceType<typeof UpRoughTingSynth>, now: number) => void, halt: boolean) => {
      freshContext();
      heard = [];
      const s = new UpRoughTingSynth(config);
      await until(() => heard.includes('voiceSlots'));
      await settle(50);
      start(s, clock / SR);
      await settle(30);
      const sound = render(0.3), now = clock / SR;
      if (halt) stop(s as unknown as Stoppable, now + 0.01);
      // Without a song Stop also ends the loops of the hand, 0.4 s later: Play stops everything first and must not end them
      await settle(halt && playMode === 3 ? 600 : 30);
      render(0.2);
      return { sound, after: render(1), errors: errors.join() };
    };
    const sources: Record<string, Parameters<typeof peaks>[0]> = {
      key: (s) => s.triggerAttack('C4', undefined, 1),
      'song note': (s) => s.songAttack('E4', undefined, 1),
      'voice sample': (s) => s.voicePlay(true),
    };
    for (const [name, start] of Object.entries(sources)) {
      const on = await peaks(start, false), off = await peaks(start, true);
      expect(on.after, `${name} runs on without a stop (${on.errors})`).toBeGreaterThan(AUDIBLE);
      expect(off.sound, `${name} sounds before the stop`).toBeGreaterThan(AUDIBLE);
      expect(off.after, `${name} after the stop`).toBeLessThanOrEqual(QUIET);
    }
    const ahead: Parameters<typeof peaks>[0] = (s, now) => { s.triggerAttack('C5', now + 0.8, 1); };
    expect((await peaks(ahead, false)).after, 'a note sent ahead starts without a stop').toBeGreaterThan(AUDIBLE);
    expect((await peaks(ahead, true)).after, 'a note sent ahead after the stop').toBeLessThanOrEqual(QUIET);
  }, 120_000);

  it('SunVoxModularSynth: drops the rows sent ahead, then lets the note go', async () => {
    const { SunVoxModularSynth } = await import('@/engine/sunvox-modular/SunVoxModularSynth');
    const sent: string[] = [];
    const engine = { sendMessage: (m: Msg) => sent.push(`${m.type} ${m.handle} ${m.moduleId}`), noteOff: (h: number, m: number, t: number) => sent.push(`noteOff ${h} ${m} ${t}`) };
    const s = Object.assign(Object.create(SunVoxModularSynth.prototype) as object, { engine, _handle: 2, _noteTargetSvId: 5, _settingUp: false, _disposed: false }) as unknown as Stoppable;
    stop(s, 1.5);
    expect(sent).toEqual(['cancelNotes 2 5', 'noteOff 2 5 1.5']);
  });
});
