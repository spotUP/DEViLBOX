/**
 * G24: in the native replayers below a note edit is heard WHILE the song plays, without a restart (the real worklets, the store's
 * own route; see helpers/liveSwapCheck.ts): before the edit the audio is the song's, after it the edited module's from the
 * start sample for sample, and it differs from the unedited song. Some cases start the song at a later position: the
 * edited song has to come in at that position, not at the frames played since the start.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { musicMakerWorkletModule } from '@lib/import/formats/MusicMakerParser';
import { assertLiveSwap, importSong, type LiveSwapSpec, type LiveCell } from './helpers/liveSwapCheck';
import { openWorklet } from './helpers/workletHarness';
import { loadSharedWorkletScripts } from './workletHarness';

const { live } = vi.hoisted(() => ({
  live: () => ({
    hasInstance: () => !!(globalThis as { __liveEngine?: unknown }).__liveEngine,
    getInstance: () => (globalThis as { __liveEngine?: unknown }).__liveEngine,
  }),
}));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
vi.mock('@/engine/eupmini/EupminiEngine', () => ({ EupminiEngine: live() }));
vi.mock('@/engine/musicmaker/MusicMakerEngine', () => ({ MusicMakerEngine: live() }));
vi.mock('@/engine/soundfx/SoundFxEngine', () => ({ SoundFxEngine: live() }));
vi.mock('@/engine/gmc/GmcEngine', () => ({ GmcEngine: live() }));
vi.mock('@/engine/soundfactory/SoundFactory2Engine', () => ({ SoundFactory2Engine: live() }));
vi.mock('@/engine/sawteeth/SawteethEngine', () => ({ SawteethEngine: live() }));
vi.mock('@/engine/stonetracker/StoneTrackerEngine', () => ({ StoneTrackerEngine: live() }));
vi.mock('@/engine/mdxmini/MdxminiEngine', () => ({ MdxminiEngine: live() }));
vi.mock('@/engine/tfm/TFMEngine', () => ({ TFMEngine: live() }));
vi.mock('@/engine/instereo1/InStereo1Engine', () => ({ InStereo1Engine: live() }));
vi.mock('@/engine/soundcontrol/SoundControlEngine', () => ({ SoundControlEngine: live() }));
vi.mock('@/engine/steveturner/SteveTurnerEngine', () => ({ SteveTurnerEngine: live() }));
vi.mock('@/lib/import/AdPlugPlayer', () => ({
  getAdPlugPlayer: () => {
    const engine = (globalThis as { __liveEngine?: object }).__liveEngine;
    return { stop: () => {}, ...engine, playing: !!engine };
  },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

type Msg = Record<string, unknown>;
const SONGS = 'public/data/songs';
const bank = (f: string): ArrayBuffer => new Uint8Array(readFileSync(resolve(process.cwd(), SONGS, 'euphony/Mondschein', f))).buffer;
const eup = (type: string, module: ArrayBuffer): Msg => ({ type, moduleData: module, fmBank: bank('fmtone2.fmb'), pcmBank: bank('piano.pmb') });
const loadAndPlay = (module: ArrayBuffer): Msg[] => [{ type: 'loadModule', moduleData: module }, { type: 'play' }];
const swapMessage = (module: ArrayBuffer): Msg => ({ type: 'swapModule', moduleData: module });
/** The SoundFactory load args as the engine class posts them. */
const sfArgs = (args: unknown[]): Msg => ({ rowStep: args[0], totalRows: args[1], loopRows: args[2] });

const SEEK_FRAMES = 4 * 44100;
const SEEK_TICK = 200;

const load = (module: ArrayBuffer): Msg[] => [{ type: 'loadModule', moduleData: module }];
const loadSeekPlay = (module: ArrayBuffer): Msg[] => { const [l, play] = loadAndPlay(module); return [l, { type: 'seekFrames', frame: SEEK_FRAMES }, play]; };
const STONE_BANK = `${SONGS}/stonetracker/hypnosphere.sps`;
const stoneBank = (): ArrayBuffer => new Uint8Array(readFileSync(resolve(process.cwd(), STONE_BANK))).buffer;

/** An AdPlug song: the player outside the engine registry, handed the file its next play would load (adplugLoadArgs). */
const adplug = (path: string, companions: string[] = []): LiveSwapSpec => {
  const file = `${SONGS}/ad-lib/${path}`;
  const files = companions.map((c) => `${SONGS}/ad-lib/${c}`);
  const named = files.map((c) => ({ name: c.split('/').pop()!, data: new Uint8Array(readFileSync(resolve(process.cwd(), c))) }));
  return {
    file, companions: files, worklet: { dir: 'adplug', name: 'AdPlugPlayer', factory: 'createAdPlugPlayer' }, route: 'adplug-module',
    start: (m) => [{ type: 'load', data: new Uint8Array(m), filename: file.split('/').pop(), companions: named }],
    swapMessage: (m, [filename, given, ticksPerRow]) => ({ type: 'swapModule', data: new Uint8Array(m), filename, companions: given, ticksPerRow }),
    oracle: async (song) => {
      const { adplugLoadArgs } = await import('@/lib/export/CmfExporter');
      return (await adplugLoadArgs(song, song.adplugFileData!))[0];
    },
    pre: 300, post: 2000,
  };
};

/** firstPattern: the window lies inside the first pattern, so only its notes can be heard. formatEngine: the format's engine setting that plays the song in this worklet. */
const cases: Array<{ name: string; spec: LiveSwapSpec; firstPattern?: true; formatEngine?: { key: 'inStereo1'; mode: 'native' } }> = [
  { name: 'Euphony', spec: {
    file: `${SONGS}/euphony/Mondschein/Mondschein.eup`, worklet: { dir: 'eupmini', name: 'Eupmini', factory: 'createEupmini' },
    start: (m) => [eup('loadModule', m)], swapMessage: (m) => eup('swapModule', m), pre: 300, post: 2000 } },
  { name: 'MusicMaker V8', spec: {
    file: `${SONGS}/musicmaker-v8/house2.mm8`, worklet: { dir: 'musicmaker', name: 'MusicMaker', factory: '' },
    start: (m) => [{ type: 'loadModule', module: musicMakerWorkletModule(m) }],
    swapMessage: (m) => ({ type: 'swapModule', module: musicMakerWorkletModule(m) }), pre: 300, post: 2000 } },
  { name: 'SoundFX', spec: {
    file: `${SONGS}/soundfx/operation_stealth.sfx`, worklet: { dir: 'soundfx', name: 'SoundFx', factory: 'createSoundFx' },
    start: loadAndPlay, swapMessage, pre: 300, post: 2000 } },
  { name: 'Game Music Creator', spec: {
    file: `${SONGS}/game-music-creator/knights_of_sky.gmc`, worklet: { dir: 'gmc', name: 'Gmc', factory: 'createGmc' },
    start: loadAndPlay, swapMessage, pre: 300, post: 2000 } },
  { name: 'Game Music Creator, started at 4 s', spec: {
    file: `${SONGS}/game-music-creator/knights_of_sky.gmc`, worklet: { dir: 'gmc', name: 'Gmc', factory: 'createGmc' },
    start: loadSeekPlay,
    swapMessage, pre: 300, post: 2000 } },
  { name: 'SoundFactory', spec: {
    file: `${SONGS}/soundfactory/goldrunner.psf`, worklet: { dir: 'soundfactory', name: 'SoundFactory2', factory: 'createSoundFactory' },
    start: loadAndPlay, swapMessage: (m, args) => ({ ...swapMessage(m), ...sfArgs(args) }), pre: 300, post: 2000 } },
  { name: 'SoundFactory, started at tick 200', spec: {
    file: `${SONGS}/soundfactory/goldrunner.psf`, worklet: { dir: 'soundfactory', name: 'SoundFactory2', factory: 'createSoundFactory' },
    start: (m) => { const [load, play] = loadAndPlay(m); return [load, { type: 'seek', tick: SEEK_TICK }, play]; },
    swapMessage: (m, args) => ({ ...swapMessage(m), ...sfArgs(args) }), pre: 300, post: 2000 } },
  { name: 'Sawteeth', spec: {
    file: `${SONGS}/sawteeth/okolaNUKE.st`, worklet: { dir: 'sawteeth', name: 'Sawteeth', factory: 'createSawteeth' },
    start: load, swapMessage, pre: 300, post: 2000 } },
  { name: 'StoneTracker', firstPattern: true, spec: {
    file: `${SONGS}/stonetracker/hypnosphere.spm`, companions: [STONE_BANK], worklet: { dir: 'stonetracker', name: 'StoneTracker', factory: 'createStoneTracker' },
    start: (m) => [{ type: 'loadModule', moduleData: m, sampleData: stoneBank() }],
    swapMessage: (m, args) => ({ ...swapMessage(m), sampleData: args[0] }), pre: 300, post: 2000 } },
  { name: 'MDX', spec: {
    file: `${SONGS}/mdx/1943kaia.mdx`, worklet: { dir: 'mdxmini', name: 'Mdxmini', factory: 'createMdxmini' },
    start: load, swapMessage: (m, args) => ({ ...swapMessage(m), pdxData: args[0] }), pre: 300, post: 2000 } },
  { name: 'TFM Music Maker', spec: {
    file: `${SONGS}/tfm-music-maker/rainstorm.tfe`, worklet: { dir: 'tfm', name: 'TFM', factory: 'createTFM' },
    start: load, swapMessage, pre: 300, post: 2000 } },
  { name: 'InStereo! 1.0, started at 4 s', formatEngine: { key: 'inStereo1', mode: 'native' }, spec: {
    file: `${SONGS}/instereo!/fantasi8.is`, worklet: { dir: 'instereo1', name: 'InStereo1', factory: 'createInStereo1' },
    start: loadSeekPlay, swapMessage, pre: 300, post: 2000 } },
  { name: 'SoundControl, started at 4 s', spec: {
    file: `${SONGS}/soundcontrol/north sea inferno ongame1.sc`, worklet: { dir: 'soundcontrol', name: 'SoundControl', factory: 'createSoundControl' },
    start: loadSeekPlay, swapMessage, pre: 300, post: 2000 } },
  { name: 'Steve Turner', spec: {
    file: `${SONGS}/steve-turner/offroad.jpo`, worklet: { dir: 'steveturner', name: 'SteveTurner', factory: 'createSteveTurner' },
    start: load, swapMessage, pre: 300, post: 2000 } },
  { name: 'AdPlug RAD', spec: adplug('Reality AdLib Tracker/FBY/action.rad') },
  { name: 'AdPlug CMF', spec: adplug('Creative Music File/WH Sim/pdemo theme ii.cmf') },
  { name: 'AdPlug LucasArts', spec: adplug('LucasArts/Michael Land/monkey island - lechuck.laa') },
  { name: 'AdPlug HSC', spec: adplug('HSC AdLib Composer/Chris Korte/crystal 2.hsc') },
  { name: 'AdPlug Visual Composer', spec: adplug('Visual Composer/_unknown/roadrunn.rol', ['Visual Composer/_unknown/standard.bnk']) },
  { name: 'AdPlug AdLib Tracker 2 version 1', spec: adplug('AdLib Tracker 2/Nula/kulje.a2m') },
  { name: 'AdPlug AdLib Tracker 2 version 5', spec: adplug('AdLib Tracker 2/Nula/fresh.a2m') },
];

/** The keyboard preview output (outputs[1]) of a Sawteeth song that takes `swaps` swaps while a key is held. */
async function heldKeyThroughSwaps(swaps: number): Promise<Float32Array> {
  const song = (): ArrayBuffer => new Uint8Array(readFileSync(resolve(process.cwd(), `${SONGS}/sawteeth/okolaNUKE.st`))).buffer;
  const h = await openWorklet({ dir: 'sawteeth', name: 'Sawteeth', factory: 'createSawteeth' });
  const proc = h.proc as { process(i: unknown[], o: Float32Array[][]): boolean };
  const heard: number[] = [];
  const run = (blocks: number): void => {
    for (let b = 0; b < blocks; b++) {
      const key = new Float32Array(128);
      proc.process([], [[new Float32Array(128), new Float32Array(128)], [key, new Float32Array(128)]]);
      heard.push(...key);
    }
  };
  await h.send({ type: 'loadModule', moduleData: song() });
  await h.send({ type: 'createPlayer', ins: 1, requestId: 1 });
  const { handle } = h.posted.find((m) => m.type === 'playerCreated') as { handle: number };
  expect(handle).toBeGreaterThanOrEqual(0);
  await h.send({ type: 'noteOn', handle, note: 49, velocity: 127 });
  for (let s = 0; s < 3; s++) {
    if (s < swaps) await h.send(swapMessage(song()));
    run(100);
  }
  expect(h.posted.filter((m) => m.type === 'moduleSwapped').length, 'swaps done').toBe(swaps);
  return Float32Array.from(heard);
}

it('Sawteeth: a held keyboard note sounds on through the swaps its edits cause', { timeout: 120000 }, async () => {
  loadSharedWorkletScripts();
  const plain = await heldKeyThroughSwaps(0);
  expect(plain.some((v) => Math.abs(v) > 0.001), 'the key sounds').toBe(true);
  expect(await heldKeyThroughSwaps(3)).toEqual(plain);
});

describe('a note edit is heard while the song plays', { timeout: 600000 }, () => {
  beforeAll(async () => {
    loadSharedWorkletScripts();
    // An .a2m grid comes from the AdPlug WASM, fetched from public/.
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = String(url).split('?')[0];
      if (!path.startsWith('/adplug/')) return realFetch(url, init);
      return new Response(readFileSync(resolve(process.cwd(), `public${path}`)), { headers: { 'Content-Type': path.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
    // The .a2m writer is loaded once per page: hand it the node build, the empty song itself is refused.
    const { writeA2m } = await import('@/lib/export/A2mExporter');
    const a2m = new Uint8Array(readFileSync(resolve(process.cwd(), `${SONGS}/ad-lib/AdLib Tracker 2/Nula/kulje.a2m`))).buffer;
    await writeA2m({ adplugFileData: a2m, songPositions: [], patterns: [] } as never, async () => (await import('../../../public/a2m/A2mEdit.js')).default({
      locateFile: (f: string) => resolve(process.cwd(), 'public/a2m', f),
    })).catch(() => {});
  });
  for (const { name, spec, firstPattern, formatEngine } of cases) {
    it(`${name}: the song plays on from where it was, as the edited module`, async () => {
      if (formatEngine) {
        const { useSettingsStore } = await import('@/stores/useSettingsStore');
        useSettingsStore.getState().setFormatEngine(formatEngine.key, formatEngine.mode);
      }
      await importSong(spec.file, spec.companions);
      const { useTrackerStore } = await import('@/stores/useTrackerStore');
      // Notes in playing order; the first whose edit is audible in the window is measured.
      const { patterns, patternOrder } = useTrackerStore.getState();
      const cells: LiveCell[] = [];
      [...new Set(patternOrder)].slice(0, firstPattern ? 1 : 8).forEach((p) => {
        const here: LiveCell[] = [];
        patterns[p].channels.forEach((c, ch) => c.rows.forEach((cell, row) => { if (cell.note > 0 && cell.note < 97) here.push({ p, ch, row }); }));
        cells.push(...here.sort((a, b) => a.row - b.row));
      });
      expect(cells.length, 'the first patterns have notes to edit').toBeGreaterThan(0);
      const step = Math.max(1, Math.floor(cells.length / 24));
      await assertLiveSwap(expect as never, spec, cells.filter((_c, i) => i % step === 0), (cell) => {
        const cur = useTrackerStore.getState().patterns[cell.p].channels[cell.ch].rows[cell.row].note;
        useTrackerStore.getState().setCell(cell.ch, cell.row, { note: cur + (cur > 60 ? -2 : 2) });
      });
    });
  }
});
