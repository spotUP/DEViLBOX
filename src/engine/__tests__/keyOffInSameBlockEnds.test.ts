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

import { useFormatStore } from '@/stores/useFormatStore';
import { registerTrackerStore } from '@/stores/storeAccess';

registerTrackerStore({ getState: () => ({ patterns: [], patternOrder: [] }) });

type Msg = Record<string, unknown>;
interface Port { onmessage: ((e: { data: Msg }) => void) | null; postMessage(m: Msg): void; start(): void; close(): void }
interface Processor { port: Port; process(i: Float32Array[][], o: Float32Array[][], p: object): boolean }
interface HostNode { proc: Processor; outs: number[] }

const publicFile = (url: string) => resolve(ROOT, 'public', decodeURIComponent(String(url).replace(/^https?:\/\/[^/]*/, '').replace(/[?#].*$/, '')).replace(/^\.?\/+/, ''));
const settle = (ms = 5) => new Promise((r) => setTimeout(r, ms));
let clock = 0;                                             // frames rendered
let nodes: HostNode[] = [];
let errors: string[] = [];
const processors = new Map<string, new (o: object) => Processor>();
let workletPort: Port | null = null;                       // the port the processor under construction takes

const newPort = (post: (m: Msg) => void): Port => ({ onmessage: null, postMessage: post, start() {}, close() {} });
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
    const own: Port = newPort((data) => queueMicrotask(() => { heard.push(String(data?.type)); inner.onmessage?.({ data }); }));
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
const synthKey = (Synth: Cls, config: unknown, note: unknown = 'C4'): MakeKey => () => {
  const s = new Synth(config) as Keys;
  void s.init?.();
  return {
    attack: () => { if (s.triggerAttack) s.triggerAttack(note); else s.noteOn!(note); },
    release: () => { if (s.triggerRelease) s.triggerRelease(s.triggerRelease.length && Synth.name === 'PinkTromboneSynth' ? undefined : note); else s.noteOff!(note); },
  };
};
const synths = import.meta.glob<object>('../{tulle,atek303,braids,mda-epiano,setbfree,monk,mda-dx10,aeolus,sfizz,fm1dub,bass303,dubplate,tal-noizemaker,plaits,loafbreaker,mda-jx10,synthv1,lace,dfd-acid,elements,kwasub,fm1amb,rings,zynaddsubfx,minitone303,chordism,raffo,monique,amsynth,oidos,tunefish,pinktrombone,vl1}/*Synth.ts', { eager: true });
for (const [path, mod] of Object.entries(synths)) {
  const Synth = classes(mod).find((c) => 'triggerAttack' in c.prototype || 'noteOn' in c.prototype);
  if (Synth) ROWS[label(path)] = ['C4', 'C3'].map((n) => synthKey(Synth, undefined, n));
}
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
engine('pxtone/PxtoneKeyEngine', NOTES, store({ pxtoneFileData: 'piston-collage/obj1263-1.ptcop' }));

ROWS.GeonkickEngine = [async () => {
  const { GeonkickEngine } = await import('@/engine/geonkick/GeonkickEngine');
  const e = GeonkickEngine.getInstance();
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
