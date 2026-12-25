// @vitest-environment node
/**
 * 2026-12-24: a key on an instrument of a Psycle, StoneTracker, MusicMaker, TFM Music Maker, Euphony, Rob Hubbard ST, PreTracker, Music Assembler or MaxTrax song was silent,
 * their players have no note-on. A key now plays a copy of the song that holds one note: WholeSongKeyboardSynth -> the key engine -> the real worklet and wasm.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { startWorklet, stereoOutputs, songBuffer, type JsTransform } from './workletHarness';
import { actionamicsTransform } from '../actionamics/ActionamicsEngine';
import { registerFormatStore } from '../../stores/storeAccess';
import { musicMakerWorkletModule } from '../../lib/import/formats/MusicMakerParser';
import { parseRobHubbardSTFile } from '../../lib/import/formats/RobHubbardSTParser';
import { xmNoteToPeriod } from '../../lib/xmConversions';
import { T0astEngine } from '../t0ast/T0astEngine';
import { T0astKeyEngine } from '../t0ast/T0astKeyEngine';
import { BeRoTrackerEngine } from '../berotracker/BeRoTrackerEngine';
import { BeRoTrackerKeyEngine } from '../berotracker/BeRoTrackerKeyEngine';
import { PreTrackerEngine, preTrackerTransform } from '../pretracker/PreTrackerEngine';
import { PreTrackerKeyEngine } from '../pretracker/PreTrackerKeyEngine';
import { MaEngine } from '../ma/MaEngine';
import { MaKeyEngine } from '../ma/MaKeyEngine';
import { loadMaModule, MA_PAL_CLOCK, MA_PERIODS } from '../../lib/import/formats/maModule';
import { MA_FILES } from './maOracle';
import { MaxTraxEngine } from '../maxtrax/MaxTraxEngine';
import { MaxTraxKeyEngine } from '../maxtrax/MaxTraxKeyEngine';
import { parseMaxTraxFile } from '../../lib/import/formats/MaxTraxParser';
import { decodeMaxTraxSamples, encodeMaxTrax, locateMaxTraxSampleInTailRaw, maxTraxHighestNote, parseMaxTrax } from '../../lib/import/formats/maxtrax/maxtraxFormat';
import { keyVoiceConfig } from '../keyVoiceConfig';
import { RobHubbardSTKeyEngine } from '../robhubbardst/RobHubbardSTKeyEngine';
import { withoutWorkerLocation } from '@engine/wasm/WASMSingletonBase';
import { hasWholeSongKeyboard, WholeSongKeyboardSynth } from '../wholeSongKeyboard/WholeSongKeyboardSynth';

const { told, context } = vi.hoisted(() => ({
  told: [] as string[],
  context: { currentTime: 0, sampleRate: 48000, createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) },
}));
vi.mock('@stores/useNotificationStore', () => ({ notify: { info: (m: string) => told.push(m) } }));
vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()), getDevilboxAudioContext: () => context,
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => {
  const real = await orig<typeof import('@engine/wasm/WASMSingletonBase')>();
  class Base extends real.WASMSingletonBase {
    protected createNode(): void {}
    protected getLoaderConfig() { return { dir: '', workletFile: '', wasmFile: '', jsFile: '' }; }
    protected async initialize(): Promise<void> { this.createNode(); }
  }
  abstract class Outputs extends real.WASMChannelOutputsEngine {
    protected override async initialize(): Promise<void> { this.createNode(); }
  }
  return { ...real, WASMSingletonBase: Base, WASMChannelOutputsEngine: Outputs };
});

const SONGS = 'public/data/songs';
/** A MusicMaker file as the format store holds it, and the instruments with a sample. */
const musicMaker = (file: string) => {
  const iff = songBuffer(`${SONGS}/${file}`);
  const { samples } = musicMakerWorkletModule(iff).instruments;
  // The worklet has no wasm and ignores the one the harness sends, so any will do.
  return { type: 'MusicMakerSynth', dir: 'musicmaker', stem: 'MusicMaker', wasmStem: '../tfm/TFM', store: () => ({ musicMakerFileData: iff }),
    instruments: samples.flatMap((s, i) => (s.length ? [i + 1] : [])), pitch: () => 1 / (rig.proc.voices as { outPeriod: number }[])[0].outPeriod };
};
const euphony = (song: string, fmBank: string, pcmBank: string) => ({ type: 'EupminiSynth', dir: 'eupmini', stem: 'Eupmini', instruments: [1], pitch: () => fundamental(),
  store: () => ({ eupFileData: songBuffer(`${SONGS}/euphony/${song}`), eupFmBankData: songBuffer(`${SONGS}/euphony/${fmBank}`), eupPcmBankData: songBuffer(`${SONGS}/euphony/${pcmBank}`) }) });
interface Row {
  type: string; dir: string; stem: string; wasmStem?: string; transform?: JsTransform; instruments: number[]; store: () => Record<string, ArrayBuffer>;
  /** Frequency, in any unit, of the note that sounds. */
  pitch?: () => number;
  /** Set when the player has a note-on and its instruments a release of their own: seconds until a tenth of the note is left. */
  release?: number;
  /** Least peak of a key (0.01): these files hold instruments that the song itself plays this quietly. */
  floor?: number;
  /** Instruments that the file itself holds at one pitch: every key sounds the same. */
  fixedPitch?: number[];
}
const T0AST: Row = { type: 'T0astWasmSynth', dir: 't0ast', stem: 'T0ast', transform: actionamicsTransform, instruments: Array.from({ length: 16 }, (_, i) => i + 1), release: 2, floor: 2e-4,
  store: () => ({ t0astFileData: songBuffer(`${SONGS}/t0ast/BeRo - popcorn.t0ast`) }) };
const BEROTRACKER: Row = { type: 'BeRoTrackerWasmSynth', dir: 'berotracker', stem: 'BeRoTracker', transform: actionamicsTransform, release: 4, floor: 5e-4,
  instruments: [3, 4, 5, 6, 9, ...Array.from({ length: 19 }, (_, i) => i + 14)],
  store: () => ({ beRoTrackerFileData: songBuffer(`${SONGS}/berotracker/wonderful-dream-landscapes.brt`) }) };
const RHO = `${SONGS}/rob-hubbard-st/battleships.rho`;
const ROB_HUBBARD_ST: Row = { type: 'RobHubbardSTSynth', dir: 'nuade', stem: 'Nuade', transform: actionamicsTransform, instruments: [1, 3, 4], pitch: () => crossings(),
  store: () => ({ uadeEditableFileData: songBuffer(RHO) }) };
const PRT = `${SONGS}/pretracker/the little things.prt`;
const PRETRACKER: Row = { type: 'PreTrackerSynth', dir: 'pretracker', stem: 'PreTracker', wasmStem: 'Pretracker', transform: preTrackerTransform,
  fixedPitch: [4], // its step bytes 5B 62 59 have bit 0x40, the player's inst_pitch_pinned
  instruments: Array.from({ length: new Uint8Array(songBuffer(PRT))[0x40] }, (_, i) => i + 1), store: () => ({ preTrackerFileData: songBuffer(PRT) }) };
/** The first song of the corpus with the most synthesis waves (2 to 128 words): these have no sample for a Sampler. An attack of 0 never gets loud (thanatos.ma, 1). */
const MA = MA_FILES.map((path) => {
  const file = songBuffer(path);
  const m = loadMaModule(new Uint8Array(file))!;
  const words = (i: number) => m.samples[m.instruments[i].sampleNumber]?.lengthWords ?? 0;
  return { path, file, words, waves: m.instruments.flatMap((_, i) => (words(i) > 1 && words(i) <= 128 && m.instruments[i].attack > 0 ? [i + 1] : [])) };
}).reduce((a, b) => (b.waves.length > a.waves.length ? b : a));
const MUSIC_ASSEMBLER: Row = { type: 'MusicAssemblerSynth', dir: 'ma', stem: 'Ma', instruments: MA.waves, store: () => ({ maFileData: MA.file }) };
const DARKSEED = `${SONGS}/maxtrax/darkseed (00).mxtx`;
const MAXTRAX: Row = { type: 'MaxTraxSynth', dir: 'maxtrax', stem: 'Maxtrax', instruments: [1, 2, 3, 4, 5, 6, 7, 8, 9], release: 4, store: () => ({ maxTraxFileData: songBuffer(DARKSEED) }) };
/** Type, worklet folder and file, what the format store holds, the instruments to press. */
const TABLE: Row[] = [
  { type: 'CpsycleSynth', dir: 'cpsycle', stem: 'Cpsycle', instruments: [5],
    store: () => ({ psycleFileData: songBuffer(`${SONGS}/psycle/8bit05.psy`) }) },
  { type: 'StoneTrackerSynth', dir: 'stonetracker', stem: 'StoneTracker', instruments: Array.from({ length: 32 }, (_, i) => i + 1),
    store: () => ({ stoneTrackerFileData: songBuffer(`${SONGS}/stonetracker/hypnosphere.spm`), stoneTrackerSampleData: songBuffer(`${SONGS}/stonetracker/hypnosphere.sps`) }) },
  musicMaker('music-maker-4v/easystyleofmsx.mm4'),
  musicMaker('musicmaker-v8/house2.mm8'),
  musicMaker('musicmaker-v8/roetzmegoem.mm8'),
  { type: 'TFMSynth', dir: 'tfm', stem: 'TFM', instruments: [1, 2, 3, 4, 5, 6, 7, 8, 9], pitch: () => fundamental(),
    store: () => ({ tfmFileData: songBuffer(`${SONGS}/tfm-music-maker/rainstorm.tfe`) }) },
  euphony('Mondschein/Mondschein.eup', 'Mondschein/fmtone2.fmb', 'Mondschein/piano.pmb'),
  euphony('Requiem/REQUIEM.eup', 'Requiem/fmp.fmb', 'Requiem/aochan.pmb'),
  euphony('Schumann - Traumerei/Traumerei.eup', 'Schumann - Traumerei/fmtone2.fmb', 'Schumann - Traumerei/piano.pmb'),
  ROB_HUBBARD_ST,
  PRETRACKER,
  MUSIC_ASSEMBLER,
  MAXTRAX,
  { ...MAXTRAX, instruments: [8], pitch: () => fundamental() },
  { ...MAXTRAX, instruments: Array.from({ length: 13 }, (_, i) => i + 1), store: () => ({ maxTraxFileData: songBuffer(`${SONGS}/maxtrax/antmusic.mxtx`) }) },
  { ...MAXTRAX, instruments: [1, 2, 3, 4, 5], store: () => ({ maxTraxFileData: songBuffer(`${SONGS}/maxtrax/contraptionzack-funkfest.mxtx`) }) },
  T0AST,
  { ...T0AST, instruments: [9], pitch: () => fundamental() },
  BEROTRACKER,
  { ...BEROTRACKER, instruments: [30], pitch: () => fundamental() },
  // The fade of instrument 6, still in the mixer when the next key came, ended the note of instrument 9 on about half the keys.
  { ...BEROTRACKER, instruments: [6, 9, 6, 9, 6, 9, 6, 9] },
];

type Rig = Awaited<ReturnType<typeof startWorklet>>;
let row = TABLE[0];
let rig: Rig;
let sent: Promise<void> = Promise.resolve();
class FakeNode {
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (m: { type: string }) => {
      sent = sent.then(async () => {
        if (m.type !== 'init') return rig.send(m);
        // As loadWASMAssets hands the glue over: T0AST, which starts first, leaves a scope that looks like a worker's.
        rig = await startWorklet(row.dir, row.stem, async (code) => withoutWorkerLocation(row.transform ? await row.transform(code) : code), row.wasmStem);
        // The MaxTrax worklet starts its wasm without handing out the promise.
        for (let i = 0; i < 200 && !rig.posted.length; i++) await new Promise((r) => setTimeout(r, 10));
        if (!rig.posted.some((p) => p.type === 'ready')) throw new Error(`${row.dir} did not start: ${JSON.stringify(rig.posted)}`);
        this.port.onmessage?.({ data: { type: 'ready' } });
      });
    },
  };
  connect() {}
  disconnect() {}
}
const landed = async () => { for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 5)); await sent; } };
/** 0.5 s of the left and right output. */
function render(): number[] {
  const all: number[] = [];
  for (let b = 0; b < 188; b++) { const out = stereoOutputs(1); rig.proc.process([], out); all.push(...out[0][0], ...out[0][1]); }
  return all;
}
/** The fundamental of the next 4096 frames of the left output, by autocorrelation. */
function fundamental(): number {
  const x: number[] = [];
  while (x.length < 4096) { const out = stereoOutputs(1); rig.proc.process([], out); x.push(...out[0][0]); }
  const at = (lag: number) => { let s = 0, a = 0, b = 0; for (let i = 0; i < 2048; i++) { s += x[i] * x[i + lag]; a += x[i] ** 2; b += x[i + lag] ** 2; } return s / Math.sqrt(a * b); };
  const r = Array.from({ length: 1600 }, (_, lag) => at(lag));
  r.fill(0, 0, r.findIndex((v) => v < 0.5)); // the peak at lag 0 is no period
  const top = Math.max(...r);
  const lag = r.findIndex((v, i) => v > 0.95 * top && v >= r[i - 1] && v >= r[i + 1]);
  return 48000 / lag;
}
/** Waves per second over 0.96 s of the louder side: the mean frequency, also of a list of semitones that changes every tick. */
function crossings(): number {
  const sides: number[][] = [[], []];
  while (sides[0].length < 46080) { const out = stereoOutputs(1); rig.proc.process([], out); sides[0].push(...out[0][0]); sides[1].push(...out[0][1]); }
  const x = peak(sides[0]) >= peak(sides[1]) ? sides[0] : sides[1];
  return x.filter((v, i) => i > 0 && v > 0 && x[i - 1] <= 0).length / (x.length / 48000);
}
const peak = (x: number[]) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('keys on whole-song players without a note-on', { timeout: 120_000 }, () => {
  beforeAll(() => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    vi.stubGlobal('fetch', async (url: string) => {
      const b = songBuffer(`public/${String(url).replace(/^\//, '')}`);
      return { ok: true, arrayBuffer: async () => b, text: async () => new TextDecoder().decode(b) };
    });
  });

  it.each(TABLE)('$type $#: a key sounds, another key sounds different, and the release ends it', async (r) => {
    row = r;
    const store = r.store();
    registerFormatStore({ getState: () => store });
    expect(hasWholeSongKeyboard(r.type)).toBe(true);
    const synth = new WholeSongKeyboardSynth(r.type);
    const silent: number[] = [], same: number[] = [], ringing: number[] = [], offPitch: string[] = [];
    for (const id of r.instruments) {
      synth.set('instrumentIndex', id - 1);
      synth.triggerAttack('C3', undefined, 1);
      await landed();
      const low = render();
      if (peak(low) < (r.floor ?? 0.01)) silent.push(id);
      const c = r.pitch?.();
      synth.triggerAttack('G3', undefined, 1);
      await landed();
      if (render().every((v, i) => v === low[i])) same.push(id);
      const ratio = c ? r.pitch!() / c : 1.5;
      if (Math.abs(ratio / 1.5 - 1) > 0.02) offPitch.push(`${id}: ${ratio.toFixed(3)}`);
      synth.triggerRelease('G3');
      await landed();
      for (let s = 0; s < (r.release ?? 0); s += 0.5) render();
      if (peak(render()) > (r.release ? peak(low) / 10 : 0)) ringing.push(id);
    }
    expect({ silent, same, ringing, offPitch }).toEqual({ silent: [], same: r.fixedPitch ?? [], ringing: [], offPitch: [] });
  });

  it.each([
    [T0AST, T0astEngine, T0astKeyEngine, 4, 'level'],
    [BEROTRACKER, BeRoTrackerEngine, BeRoTrackerKeyEngine, 14, '0'],
  ] as const)('$type: a key leaves the engine of the playing song alone, and an instrument edit is heard on the next key', async (r, song, keys, id, volume) => {
    row = r;
    keys.getInstance().dispose();
    const store = r.store();
    registerFormatStore({ getState: () => store });
    const synth = new WholeSongKeyboardSynth(r.type);
    synth.set('instrumentIndex', id - 1);
    const press = async () => {
      synth.triggerAttack('C3', undefined, 1);
      await landed();
      const p = peak(render());
      synth.triggerRelease('C3');
      await landed();
      for (let s = 0; s < 4; s += 0.5) render();
      return p;
    };
    expect(await press()).toBeGreaterThan(0.01);
    expect(song.hasInstance()).toBe(false);
    keys.getInstance().setInstrumentParam(id - 1, volume, 0);
    await landed();
    expect(await press()).toBeLessThan(1e-4);
  });

  it('a PreTracker instrument edit in the song is heard on the next key', async () => {
    row = PRETRACKER;
    const store = row.store();
    registerFormatStore({ getState: () => store });
    const song = PreTrackerEngine.getInstance(); // its node comes first: the rig is the one of the key engine
    PreTrackerKeyEngine.getInstance().dispose();
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', 0);
    const press = async () => {
      synth.triggerAttack('C3', undefined, 1);
      await landed();
      const heard = render();
      synth.triggerRelease('C3');
      await landed();
      return heard;
    };
    const asLoaded = await press();
    expect(peak(asLoaded)).toBeGreaterThan(0.01);
    expect(await press()).toEqual(asLoaded);
    song.setInstInfo(0, { vibratoDelay: 1, vibratoDepth: 0, vibratoSpeed: 0, adsrAttack: 1, adsrDecay: 1, adsrSustain: 0, adsrRelease: 1, patternSteps: 0 });
    await landed();
    expect(await press()).not.toEqual(asLoaded);
  });

  it('a Music Assembler key leaves the song engine alone, and an instrument edit is heard on every later key', async () => {
    row = MUSIC_ASSEMBLER;
    MaKeyEngine.getInstance().dispose();
    const store = row.store();
    registerFormatStore({ getState: () => store });
    const id = MA.waves[MA.waves.length - 1]; // not the first: the worklet once put every edit on instrument 1
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', id - 1);
    const press = async () => {
      synth.triggerAttack('C3', undefined, 1);
      await landed();
      const heard = render();
      synth.triggerRelease('C3');
      await landed();
      return heard;
    };
    const asLoaded = await press();
    expect(MaEngine.hasInstance()).toBe(false);
    expect(await press()).toEqual(asLoaded);
    expect(peak(asLoaded)).toBeGreaterThan(0.01);
    MaKeyEngine.getInstance().setInstrumentParam(id - 1, 'attack', 0);
    for (let i = 0; i < 2; i++) expect(peak(await press())).toBe(0);
  });

  it('a Music Assembler key sounds at the pitch of the grid note', async () => {
    row = MUSIC_ASSEMBLER;
    MaKeyEngine.getInstance().dispose();
    const store = row.store();
    registerFormatStore({ getState: () => store });
    const m = loadMaModule(new Uint8Array(MA.file))!;
    const synth = new WholeSongKeyboardSynth(row.type);
    const steady = MA.waves.filter((id) => { const i = m.instruments[id - 1]; return i.arpeggio === 0 && i.vibratoDelay >= 7; }); // measured before the vibrato begins
    expect(steady.length).toBeGreaterThan(0);
    const off: string[] = [];
    for (const id of steady) {
      synth.set('instrumentIndex', id - 1);
      for (const [key, xmNote] of [['C2', 25], ['C3', 37]] as const) {
        synth.triggerAttack(key, undefined, 1);
        await landed();
        const cycle = MA_PAL_CLOCK / MA_PERIODS[xmNote - 1] / (MA.words(id - 1) * 2); // one turn of the wave
        const played = fundamental();
        console.log(`[ma] ${MA.path} instrument ${id} ${key}: ${played.toFixed(1)} Hz, wave turns at ${cycle.toFixed(1)} Hz`);
        const ratio = played / cycle; // a wave may hold several cycles
        if (Math.abs(ratio / Math.max(1, Math.round(ratio)) - 1) > 0.02) off.push(`${id} ${key}: ${ratio}`);
        synth.triggerRelease(key);
        await landed();
      }
    }
    expect(off).toEqual([]);
  });

  it('a MaxTrax key sounds at the pitch of the grid note, an octave higher 12 keys up', async () => {
    row = MAXTRAX;
    MaxTraxKeyEngine.getInstance().dispose();
    const store = row.store();
    registerFormatStore({ getState: () => store });
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', 7); // one cycle of 32 bytes, tune 0: the player's log period for note 45 (A-2) is 1016
    const heard: number[] = [];
    for (const key of ['A2', 'A3']) {
      synth.triggerAttack(key, undefined, 1);
      await landed();
      render();
      heard.push(fundamental());
      synth.triggerRelease(key);
      await landed();
    }
    console.log(`[maxtrax] A-2 ${heard[0].toFixed(1)} Hz, A-3 ${heard[1].toFixed(1)} Hz, expected ${(3546895 / 1016 / 32).toFixed(1)} Hz`);
    expect(Math.abs(heard[0] / (3546895 / 1016 / 32) - 1)).toBeLessThan(0.02);
    expect(Math.abs(heard[1] / heard[0] / 2 - 1)).toBeLessThan(0.02);
  });

  it('a MaxTrax key leaves the song and its engine alone, and an instrument edit is heard on the next key', async () => {
    row = MAXTRAX;
    MaxTraxKeyEngine.getInstance().dispose();
    const file = songBuffer(DARKSEED);
    let store: Record<string, unknown> = { maxTraxFileData: file, maxTraxData: parseMaxTrax(file) };
    registerFormatStore({ getState: () => store });
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', 7);
    const press = async () => {
      synth.triggerAttack('A2', undefined, 1);
      await landed();
      render();
      const hz = fundamental();
      synth.triggerRelease('A2');
      await landed();
      return hz;
    };
    const asLoaded = await press();
    expect(MaxTraxEngine.hasInstance()).toBe(false);
    const data = store.maxTraxData as ReturnType<typeof parseMaxTrax>;
    expect(Buffer.from(encodeMaxTrax(data)).equals(Buffer.from(file))).toBe(true);
    const tailRaw = data.tailRaw.slice();
    new DataView(tailRaw.buffer).setInt16(locateMaxTraxSampleInTailRaw(tailRaw, 7)!.headerBase + 2, 12 * 24); // tune up an octave
    store = { ...store, maxTraxData: { ...data, tailRaw } };
    expect(Math.abs((await press()) / asLoaded / 2 - 1)).toBeLessThan(0.02);
  });

  it('200 MaxTrax keys do not fill the memory of the player', async () => {
    row = MAXTRAX;
    MaxTraxKeyEngine.getInstance().dispose();
    const store = row.store();
    registerFormatStore({ getState: () => store });
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', 7);
    synth.triggerAttack('A2', undefined, 1);
    await landed();
    const size = () => (rig.proc as unknown as { getHeapU8(): Uint8Array }).getHeapU8().length;
    const first = size();
    for (let i = 0; i < 200; i++) {
      synth.triggerAttack(i % 2 ? 'A2' : 'C3', undefined, 1);
      await new Promise((r) => setTimeout(r, 0));
    }
    await landed();
    console.log(`[maxtrax] player memory ${first} bytes, after 200 keys ${size()}`);
    expect(size()).toBe(first);
    expect(peak(render())).toBeGreaterThan(0.01);
  });

  it('an instrument of a loaded MaxTrax song takes the key engine at full volume, a copy of it or another song does not', () => {
    const file = songBuffer(DARKSEED);
    let store: Record<string, unknown> = { maxTraxFileData: file };
    registerFormatStore({ getState: () => store });
    const { instruments } = parseMaxTraxFile(file, 'darkseed (00).mxtx');
    expect(instruments.map((i) => i.synthType)).toEqual(Array(9).fill('Sampler'));
    const keyed = instruments.map(keyVoiceConfig);
    expect(keyed.map((i) => i.synthType)).toEqual(Array(9).fill('MaxTraxSynth'));
    expect(keyed.every((i) => i.metadata?.modPlayback === undefined)).toBe(true); // the player scales by the bank's volume itself
    const copy = { ...instruments[0], id: 20 };
    expect(keyVoiceConfig(copy)).toBe(copy);
    store = {};
    expect(keyVoiceConfig(instruments[0])).toBe(instruments[0]);
  });

  it('no MaxTrax song of the library plays a note above the highest key', () => {
    // An octave of samples does not raise the limit: the player takes one only below its preferred period.
    const above: string[] = [];
    for (const name of ['antmusic', 'contraptionzack-funkfest', 'contraptionzack-march', 'darkseed (00)']) {
      const data = parseMaxTrax(songBuffer(`${SONGS}/maxtrax/${name}.mxtx`));
      const tune = new Map(decodeMaxTraxSamples(data).map((s) => [s.number, s.tune]));
      for (const { events } of data.scores) {
        const patch = new Map<number, number>();
        for (const e of events) {
          if (e.command === 0xc0) patch.set(e.data & 15, e.stopTime & 63);
          const t = tune.get(patch.get(e.data & 15) ?? e.data & 15); // the player starts channel n on patch n
          if (e.command < 0x80 && t !== undefined && e.command > maxTraxHighestNote(t)) above.push(`${name}: ${e.command}`);
        }
      }
    }
    expect(above).toEqual([]);
  });

  // The player's wave is 8 bytes at four times the table period. An instrument is a list of semitones, one per tick, so its
  // keys sound at the mean of them. The third voice's wave (instruments 1 and 3) crosses zero twice in a cycle.
  it.each([[1, [0], 2], [3, [0, 4, 7], 2], [4, [0, 0, 0, 0, 12], 1]])('a key on Rob Hubbard ST instrument %i sounds at the pitch of the grid note', async (id, semitones, crossingsPerCycle) => {
    row = ROB_HUBBARD_ST;
    RobHubbardSTKeyEngine.getInstance().dispose(); // its node belongs to an earlier test's player
    const store = row.store();
    registerFormatStore({ getState: () => store });
    expect(parseRobHubbardSTFile(songBuffer(RHO), 'battleships.rho').instruments.map((i) => i.synthType)).toEqual(Array(4).fill('RobHubbardSTSynth'));
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', id - 1);
    for (const [key, xmNote] of [['C3', 37], ['C4', 49]] as const) {
      synth.triggerAttack(key, undefined, 1);
      await landed();
      const expected = crossingsPerCycle * 3546895 / (4 * xmNoteToPeriod(xmNote)) / 8 * semitones.reduce((s, k) => s + 2 ** (k / 12), 0) / semitones.length;
      const played = crossings();
      console.log(`[rho] instrument ${id} ${key}: ${played.toFixed(0)} Hz, expected ${expected.toFixed(0)} Hz`);
      expect(Math.abs(played / expected - 1)).toBeLessThan(0.03);
      synth.triggerRelease(key);
      await landed();
    }
  });

  it('a Rob Hubbard ST instrument the song never plays says so', () => {
    row = ROB_HUBBARD_ST;
    const store = row.store();
    registerFormatStore({ getState: () => store });
    told.length = 0;
    const synth = new WholeSongKeyboardSynth(row.type);
    synth.set('instrumentIndex', 1);
    synth.triggerAttack('C3', undefined, 1);
    expect(told).toEqual(['The song never plays instrument 2 and the file gives it no volume, so this key has no sound.']);
  });

  it('a Psycle machine whose Windows plugin is missing says so once', async () => {
    row = TABLE[0];
    const store = row.store();
    registerFormatStore({ getState: () => store });
    told.length = 0;
    const synth = new WholeSongKeyboardSynth('CpsycleSynth');
    synth.set('instrumentIndex', 2);
    for (let i = 0; i < 2; i++) { synth.triggerAttack('C4', undefined, 1); await landed(); synth.triggerRelease('C4'); }
    expect(told).toEqual(['Psycle machine 3 is a Windows plugin that DEViLBOX does not have, so it makes no sound on the keyboard or in the song.']);
  });

  it.each([
    ['StoneTrackerSynth', 'C4', 'StoneTracker has only the notes C-1 to B-3'],
    ['MusicMakerSynth', 'C4', 'MusicMaker has only the notes C-1 to B-3'],
    ['TFMSynth', 'B0', 'TFM Music Maker has only the notes C-1 to B-7'],
    ['PreTrackerSynth', 'C6', 'PreTracker has only the notes C-1 to B-5'],
    ['MaxTraxSynth', 'A#7', 'MaxTrax instrument 1 has only the notes C-0 to A-5'],
    ['MusicAssemblerSynth', 'C4', 'Music Assembler has only the notes C-0 to B-3'],
    ['RobHubbardSTSynth', 'B7', 'Rob Hubbard ST has only the notes C-0 to G#5'],
  ])('%s: a key outside the range says so', (type, note, range) => {
    row = TABLE.find((r) => r.type === type)!;
    const store = row.store();
    registerFormatStore({ getState: () => store });
    told.length = 0;
    new WholeSongKeyboardSynth(type).triggerAttack(note, undefined, 1);
    expect(told).toEqual([`${range}, so this key has no sound. Play in a lower or higher octave.`]);
  });
});
