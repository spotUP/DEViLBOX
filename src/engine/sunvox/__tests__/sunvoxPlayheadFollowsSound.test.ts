/**
 * Owner, 2026-12-19, playing last blow.sunvox: "out of sync". SunVox played the song while the grid ran on the
 * tracker's own scheduler: started at another moment, at another row after Stop/Play or Play from a position, and
 * with the sound stopped after a seek.
 * Plays real songs through the real replayer, worklet and shipped library on a clock the test moves, and compares
 * the row shown with the line heard: frames heard divided by the frames one line takes.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const clock = vi.hoisted(() => ({ frames: 0, context: null as unknown, flashes: [] as number[] }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const param = () => ({ value: 1, rampTo() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: param() });
  const context = { get rawContext() { return clock.context; }, resume: async () => undefined };
  return {
    ...(await orig<object>()), context, getContext: () => context, start: async () => undefined,
    Gain: function () { return node(); }, Panner: function () { return { ...node(), pan: param() }; },
    Player: function () { return { ...node(), stop() {}, volume: param() }; },
    now: () => clock.frames / 48000, immediate: () => clock.frames / 48000, getTransport: () => transport,
    // Channel lights: how long after the moment it is asked for each flash is due.
    getDraw: () => ({ schedule: (_show: () => void, time: number) => { clock.flashes.push(time - clock.frames / 48000); }, cancel() {} }),
  };
});
vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/engine/ToneEngine', () => {
  const synths = new Map<number, unknown>();
  const engine = new Proxy({}, {
    get: (_t, key) => {
      if (key === 'then') return undefined;
      if (key === 'instancesOf') return () => [];
      if (key === 'forgetSynths') return () => synths.clear();
      if (key === 'getInstrument') return (id: number, inst: InstrumentConfig) => {
        if (!synths.has(id)) synths.set(id, new SunVoxModularSynth(inst.sunvoxModular ?? EMPTY_PATCH, inst.sunvox!.patchData));
        return synths.get(id);
      };
      return () => undefined;
    },
  });
  return { getToneEngine: () => engine };
});
vi.mock('@engine/dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { openSong } from '@/lib/song/openSong';
import { inlineWorkletImports, songBuffer, ROOT } from '@/engine/__tests__/workletHarness';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { SunVoxModularSynth, resetSharedSunVoxHandle } from '@/engine/sunvox-modular/SunVoxModularSynth';
import type { ModularPatchConfig } from '@/types/modular';
import type { InstrumentConfig } from '@/types/instrument';
import { TrackerReplayer, type TrackerSong } from '@/engine/TrackerReplayer';
import { getToneEngine } from '@/engine/ToneEngine';

const RATE = 48000, BLOCK = 128, LATENCY = 4800; // 100 ms from the graph to the ear
const LINE_FRAMES = 5760; // both songs: 125 BPM, 6 ticks, sv_get_song_length_frames / lines
const EMPTY_PATCH = { modules: [], connections: [] } as unknown as ModularPatchConfig;
const SONGS = [
  { file: 'public/data/songs/sunvox/last blow.sunvox', lines: 976 },
  { file: 'public/sunvox/test-tune.sunvox', lines: 64 },
];
const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;

type Processor = { port: { onmessage: ((e: { data: unknown }) => unknown) | null }; process(i: unknown[], o: Float32Array[][], p: object): boolean };
let processor: Processor;

beforeAll(() => {
  const context = {
    state: 'running', sampleRate: RATE, outputLatency: LATENCY / RATE, get currentTime() { return clock.frames / RATE; },
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    audioWorklet: { addModule: async () => {} },
  };
  clock.context = context;
  setDevilboxAudioContext(context as unknown as AudioContext);
  Object.defineProperty(globalThis, 'currentTime', { configurable: true, get: () => clock.frames / RATE });
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(ROOT, 'public', String(url).replace(/^\//, '').split('?')[0]))));
  vi.stubGlobal('AudioWorkletNode', class {
    port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void };
    constructor() {
      let Registered!: new () => Processor;
      const nodePort = this.port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => { void own.port.onmessage?.({ data: m }); } };
      const scope: Record<string, unknown> = {
        AudioWorkletProcessor: class { port = { onmessage: null, postMessage: (m: unknown) => nodePort.onmessage?.({ data: m }) }; },
        registerProcessor: (_n: string, cls: new () => Processor) => { Registered = cls; },
        sampleRate: RATE,
        performance: { now: () => (clock.frames / RATE) * 1000 }, // SunVox's ticks run with the test's clock
      };
      new Function(...Object.keys(scope), inlineWorkletImports(readFileSync(resolve(ROOT, 'public/sunvox/SunVox.worklet.js'), 'utf8'), 'sunvox'))(...Object.values(scope));
      const own = processor = new Registered();
    }
    connect() {}
    disconnect() {}
  });
  Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // the glue takes its web path
});
afterAll(() => {
  Object.defineProperty(process, 'versions', versions);
  Reflect.deleteProperty(globalThis, 'currentTime');
  vi.unstubAllGlobals();
});

let replayer: TrackerReplayer;
let shown = -1; // the song line the grid shows
let peak = 0;
afterEach(() => replayer.stop());

async function open(file: string): Promise<void> {
  resetSharedSunVoxHandle();
  (getToneEngine() as unknown as { forgetSynths(): void }).forgetSynths();
  await openSong({ kind: 'bytes', name: file.split('/').pop()!, bytes: songBuffer(file) }, { origin: 'mcp' });
  const { patterns, patternOrder } = useTrackerStore.getState();
  const starts = patternOrder.map((_, i) => patternOrder.slice(0, i).reduce((sum, p) => sum + patterns[p].length, 0));
  replayer = new TrackerReplayer();
  replayer.loadSong({
    name: file, format: 'SunVox', patterns, songPositions: patternOrder, songLength: patternOrder.length, restartPosition: 0,
    instruments: useInstrumentStore.getState().instruments, numChannels: patterns[0].channels.length, initialSpeed: 6, initialBPM: 125,
  } as unknown as TrackerSong);
  replayer.onRowChange = (row, _pattern, position) => { shown = starts[position] + row; };
  lineStarts = starts;
}
let lineStarts: number[] = [];

/** Render `lines` song lines; returns every block where the row shown is not the line heard since `from` began. */
function listen(lines: number, from: number, total: number): string[] {
  const wrong: string[] = [];
  const begin = clock.frames;
  const out = [[new Float32Array(BLOCK), new Float32Array(BLOCK)]];
  peak = 0;
  while (clock.frames < begin + lines * LINE_FRAMES + LATENCY) {
    processor.process([], out, {});
    clock.frames += BLOCK;
    for (const v of out[0][0]) peak = Math.max(peak, Math.abs(v));
    const heard = clock.frames - BLOCK - LATENCY - begin;
    if (heard < 2 * BLOCK) continue;
    // A block or two around a line change is the resolution of the report, not an offset.
    const near = [heard - 2 * BLOCK, heard, heard + BLOCK].map((f) => (from + Math.floor(f / LINE_FRAMES)) % total);
    if (!near.includes(shown)) wrong.push(`heard ${near[1]}, shown ${shown}`);
  }
  return wrong;
}

describe.each(SONGS)('the grid follows the sound of $file', ({ file, lines }) => {
  it('through the whole song and its loop', { timeout: 120000 }, async () => {
    await open(file);
    await replayer.play();
    clock.flashes.length = 0;
    expect(listen(lines + 20, 0, lines)).toEqual([]);
    expect(peak).toBeGreaterThan(0.01);
    expect(clock.flashes.length).toBeGreaterThan(0);
    expect(Math.max(...clock.flashes.map(Math.abs)), 'lights flash with the row, and only there').toBeLessThan(0.01);
  });

  it('from a later position, after Stop and Play, after a seek, and after Pause', { timeout: 120000 }, async () => {
    await open(file);
    const at = (position: number, r: number) => lineStarts[position] + r;
    // A place well into the song where SunVox has notes to play.
    const line = Math.floor(lines * 0.31);
    const place = lineStarts.filter((start) => start <= line).length - 1;
    const row = line - lineStarts[place];
    const heardAndShown = (start: number, what: string) => {
      expect(listen(6, start, lines), what).toEqual([]);
      expect(peak, `${what}: sounds`).toBeGreaterThan(0.001);
    };

    replayer.seekTo(place, row);
    await replayer.play();
    heardAndShown(line, 'play from a later position');

    replayer.seekTo(0, 16);
    expect(shown).toBe(at(0, 16)); // at once
    heardAndShown(at(0, 16), 'seek while playing');

    replayer.forcePosition(place, 0);
    heardAndShown(at(place, 0), 'play pattern while playing');

    replayer.stop();
    replayer.seekTo(0, 0);
    await replayer.play();
    heardAndShown(0, 'stop, play from the start');

    replayer.seekTo(place, row);
    heardAndShown(line, 'seek before the pause');
    replayer.pause();
    const paused = shown;
    listen(3, 0, lines);
    expect(shown, 'the grid stands still when paused').toBe(paused);
    replayer.resume();
    await vi.waitFor(() => expect(replayer.isPlaying()).toBe(true));
    await vi.dynamicImportSettled();
    heardAndShown(paused, 'resume');
  });
});

/**
 * Play Pattern went back from the main thread, after SunVox had run into the next pattern: every pass was some blocks
 * too long and began with a blip of that pattern.
 */
describe('Play Pattern loops on the sample', () => {
  type Rewinds = { _sv_rewind(slot: number, line: number): number; _sv_audio_callback(buf: number, frames: number, latency: number, time: number): number };

  it.each([
    { what: 'one pattern', from: 1, to: 1 },
    { what: 'a range of two patterns', from: 1, to: 2 },
    { what: 'the last pattern, whose end is the song end', from: -1, to: -1 },
  ])('repeats $what after its own length', { timeout: 120000 }, async ({ from, to }) => {
    await open(SONGS[0].file);
    const start = from < 0 ? lineStarts.length - 1 : from, end = to < 0 ? start : to;
    const first = lineStarts[start], past = lineStarts[end + 1] ?? SONGS[0].lines;
    const pass = (past - first) * LINE_FRAMES;
    replayer.setPatternLoop(start, end);
    replayer.seekTo(start, 0);
    await replayer.play();

    // Frames SunVox has rendered at each jump back to the first line: the length of the passes, on the sample.
    const lib = (processor as unknown as { svlib: Rewinds }).svlib;
    const { _sv_rewind: rewind, _sv_audio_callback: render } = lib;
    const jumps: { line: number; at: number }[] = [];
    const rows = new Set<number>();
    let rendered = 0;
    lib._sv_rewind = (slot, line) => { jumps.push({ line, at: rendered }); return rewind(slot, line); };
    lib._sv_audio_callback = (buf, frames, latency, time) => { rendered += frames; rows.add(shown); return render(buf, frames, latency, time); };
    try {
      listen(3 * (past - first) + 2, first, SONGS[0].lines);
    } finally {
      lib._sv_rewind = rewind;
      lib._sv_audio_callback = render;
    }
    expect(jumps).toEqual([1, 2, 3].map((n) => ({ line: first, at: n * pass })));
    expect([...rows].filter((line) => line < first || line >= past), 'rows shown outside the loop').toEqual([]);

    // Loop off: the song goes on past the pattern.
    replayer.clearPatternLoop();
    jumps.length = 0;
    lib._sv_rewind = (slot, line) => { jumps.push({ line, at: 0 }); return rewind(slot, line); };
    listen(past - first, first, SONGS[0].lines);
    lib._sv_rewind = rewind;
    expect(jumps).toEqual([]);
  });
});
