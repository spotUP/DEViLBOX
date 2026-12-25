/**
 * Owner, 2026-12-19: "sunvox show a blank pattern editor". The loader switched the tracker to a 'sunvox'
 * sub-view whose only renderer went away with the Pixi tree, so TrackerView drew nothing.
 * Opens the real song through openSong with the real worklet and the shipped SunVox library, and compares
 * the grid with the note bytes read from the file's own pattern chunks.
 *
 * Owner on that fix: "i see pattern data now but it's 100% bogus". The cells held scaled velocities (most of
 * them outside the range the volume column draws), an instrument ordinal where SunVox writes the module
 * column, and the low byte of XXYY twice. The second oracle is the shipped library itself, asked event by
 * event through sv_get_pattern_event, and the comparison is on the text the grid draws.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { openSong } from '@/lib/song/openSong';
import { inlineWorkletImports, songBuffer, ROOT } from '@/engine/__tests__/workletHarness';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { sunVoxEventToCell, sunVoxPatternEdges, sunVoxPatternEvent, sunVoxRowNumbers } from '@/lib/song/sunvoxTimeline';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { SunVoxEngine } from '@/engine/sunvox/SunVoxEngine';
import { getSharedSunVoxHandle } from '@/engine/sunvox-modular/SunVoxModularSynth';
import { useUIStore } from '@/stores/useUIStore';
import { TRACKER_SUB_VIEWS } from '@/stores/uiViews';
import { getNoteTable, instrumentGlyphs, noteGlyphs } from '@/engine/renderer/TrackerGLRenderer';
import { playerNoteByte } from '@/lib/tracker/noteValue';
import { furnaceEffectText } from '@/lib/tracker/effectNotation';
import { notify } from '@/stores/useNotificationStore';
import { getToneEngine } from '@/engine/ToneEngine';
import { TrackerReplayer, type TrackerFormat } from '@/engine/TrackerReplayer';
import { flowRules } from '@/lib/tracker/flowRules';
import { sunVoxNotesThroughMultiSynth, throughMultiSynth } from '@/engine/sunvox-modular/songNoteRoutes';

const SONG = 'public/data/songs/sunvox/last blow.sunvox';
const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;

/** The shipped SunVox library, run on its own: no worklet, no file parsing of ours. */
interface SunVoxLibrary {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _sv_init(config: number, rate: number, channels: number, flags: number): number;
  _sv_open_slot(slot: number): number;
  _sv_close_slot(slot: number): number;
  _sv_load_from_memory(slot: number, data: number, size: number): number;
  _sv_get_number_of_patterns(slot: number): number;
  _sv_get_pattern_lines(slot: number, pattern: number): number;
  _sv_get_pattern_tracks(slot: number, pattern: number): number;
  _sv_get_pattern_x(slot: number, pattern: number): number;
  _sv_get_pattern_event(slot: number, pattern: number, track: number, line: number, column: number): number;
  _sv_lock_slot(slot: number): number;
  _sv_unlock_slot(slot: number): number;
  _sv_new_module(slot: number, type: number, name: number, x: number, y: number, z: number): number;
  _sv_connect_module(slot: number, from: number, to: number): number;
  _sv_module_curve(slot: number, module: number, curve: number, data: number, length: number, write: number): number;
  _sv_get_module_ctl_value(slot: number, module: number, ctl: number, scaled: number): number;
  _sv_set_module_ctl_value(slot: number, module: number, ctl: number, value: number, scaled: number): number;
  _sv_send_event(slot: number, track: number, note: number, velocity: number, module: number, ctl: number, value: number): number;
  _sv_audio_callback(out: number, frames: number, latency: number, time: number): number;
  _sv_get_ticks(): number;
}
let sunvox: SunVoxLibrary;
/** One block of the worklet: SunVox applies controller changes there. */
let renderBlock = (): void => {};

beforeAll(async () => {
  const glue = resolve(ROOT, 'public/sunvox/SunVox.js');
  const factory = new Function('require', '__filename', '__dirname', `${readFileSync(glue, 'utf8')}\nreturn SunVoxLib;`)(
    createRequire(import.meta.url), glue, resolve(ROOT, 'public/sunvox')) as (options: object) => Promise<SunVoxLibrary>;
  sunvox = await factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/sunvox/SunVox.wasm')), print() {}, printErr() {} });
  expect(sunvox._sv_init(0, 48000, 2, 1 | 2 | 8 | 16)).toBeGreaterThanOrEqual(0); // no audio device: offline, user callback
  setDevilboxAudioContext({
    state: 'running', sampleRate: 48000, currentTime: 0,
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    audioWorklet: { addModule: async () => {} },
  } as unknown as AudioContext);
  vi.stubGlobal('fetch', async (url: string) => {
    const file = resolve(ROOT, 'public', String(url).replace(/^\//, '').split('?')[0]);
    return new Response(readFileSync(file));
  });
  vi.stubGlobal('AudioWorkletNode', class {
    port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void };
    constructor() {
      type Proc = { process(i: Float32Array[][], o: Float32Array[][], p: object): boolean; port: { onmessage: ((e: { data: unknown }) => unknown) | null } };
      let Processor!: new () => Proc;
      const nodePort = this.port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => { void proc.port.onmessage?.({ data: m }); } };
      const scope: Record<string, unknown> = {
        AudioWorkletProcessor: class { port = { onmessage: null, postMessage: (m: unknown) => nodePort.onmessage?.({ data: m }) }; },
        registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
        sampleRate: 48000, currentTime: 0,
      };
      new Function(...Object.keys(scope), inlineWorkletImports(readFileSync(resolve(ROOT, 'public/sunvox/SunVox.worklet.js'), 'utf8'), 'sunvox'))(...Object.values(scope));
      const proc = new Processor();
      renderBlock = () => { proc.process([], [[new Float32Array(128), new Float32Array(128)]], {}); };
    }
    connect() {}
    disconnect() {}
  });
  // The Emscripten glue takes its web path, as in the browser.
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
});
afterAll(() => {
  Object.defineProperty(process, 'versions', versions);
  vi.unstubAllGlobals();
});

interface FilePattern { x: number; tracks: number; lines: number; data: DataView }

/** The song's pattern chunks, read from the file itself: id, little-endian size, payload. */
function patternsInFile(buf: ArrayBuffer): FilePattern[] {
  const view = new DataView(buf);
  const out: FilePattern[] = [];
  let data: DataView | undefined, tracks = 0, lines = 0, x = 0, parent = -1;
  for (let o = 8; o + 8 <= buf.byteLength;) {
    const id = String.fromCharCode(...new Uint8Array(buf, o, 4));
    const size = view.getUint32(o + 4, true);
    o += 8;
    if (id === 'PDTA') data = new DataView(buf, o, size);
    else if (id === 'PCHN') tracks = view.getUint32(o, true);
    else if (id === 'PLIN') lines = view.getUint32(o, true);
    else if (id === 'PXXX') x = view.getInt32(o, true);
    else if (id === 'PPAR') parent = view.getUint32(o, true);
    else if (id === 'PEND') {
      out.push(data ? { x, tracks, lines, data } : { ...out[parent], x }); // a clone plays its parent's events
      data = undefined;
      parent = -1;
    }
    o += size;
  }
  return out;
}

const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, '0');
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/** One event as SunVox's editor writes it (NN VV MM CCEE XXYY), the module number in `digits` digits. */
function sunVoxText([nn, vv, mm, ccee, xxyy]: number[], digits = 2): string {
  return [
    nn === 128 ? 'OFF' : nn > 128 ? `$${hex(nn, 2)}` : nn ? `${NOTE_NAMES[(nn - 1) % 12]}${hex(Math.floor((nn - 1) / 12), 1)}` : '---',
    vv ? hex(vv, 2) : '..', mm ? hex(mm, digits) : '.'.repeat(digits),
    ccee ? hex(ccee, 4) : '....', xxyy ? hex(xxyy, 4) : '....',
  ].join(' ');
}

/** A cell as TrackerGLRenderer draws it with hex numbers: note, volume, instrument, two effect columns. */
function gridText(cell: { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2?: number; eff2?: number }, volumeHex: boolean | undefined, digits = 2): string {
  const drawsVolume = volumeHex === true ? cell.volume !== 0 : cell.volume >= 0x10 && cell.volume <= 0x50;
  const effect = (type: number, value: number) => (type || value ? furnaceEffectText(type, value) : '....');
  return [
    noteGlyphs(getNoteTable(0), cell.note, 0), drawsVolume ? hex(cell.volume & 0xff, 2) : '..', cell.instrument ? instrumentGlyphs(cell.instrument, digits, true) : '.'.repeat(digits),
    effect(cell.effTyp, cell.eff), effect(cell.effTyp2 ?? 0, cell.eff2 ?? 0),
  ].join(' ');
}

const eventKey = (line: number, note: number, ctl: number, value: number) => `${line}: ${note} ${ctl.toString(16)} ${value}`;

describe('a SunVox song in the tracker', () => {
  it('shows every event of the song on the line where SunVox plays it', { timeout: 60000 }, async () => {
    await openSong({ kind: 'bytes', name: 'last blow.sunvox', bytes: songBuffer(SONG) }, { origin: 'mcp' });

    const expected: string[] = [];
    let songEnd = 0;
    for (const p of patternsInFile(songBuffer(SONG))) {
      songEnd = Math.max(songEnd, p.x + p.lines);
      for (let line = 0; line < p.lines; line++) for (let t = 0; t < p.tracks; t++) {
        const at = (line * p.tracks + t) * 8;
        const note = p.data.getUint8(at);
        const ctl = p.data.getUint16(at + 4, true);
        if (note || ctl) expected.push(eventKey(p.x + line, note, ctl, p.data.getUint16(at + 6, true)));
      }
    }
    expect(expected.length).toBeGreaterThan(500);

    const { patterns, patternOrder } = useTrackerStore.getState();
    const shown: string[] = [];
    let start = 0;
    for (const index of patternOrder) {
      const pattern = patterns[index];
      for (const channel of pattern.channels) {
        expect(channel.rows).toHaveLength(pattern.length);
        channel.rows.forEach((cell, row) => {
          const ctl = (cell.effTyp << 8) | cell.eff;
          if (cell.note || ctl) shown.push(eventKey(start + row, cell.note === 97 ? 128 : playerNoteByte(cell.note) ?? cell.note, ctl, ((cell.effTyp2 ?? 0) << 8) | (cell.eff2 ?? 0)));
        });
      }
      start += pattern.length;
    }
    expect(start).toBe(songEnd);
    expect(shown.sort()).toEqual(expected.sort());
  });

  it.each([
    'public/data/songs/sunvox/last blow.sunvox',
    'public/sunvox/test-tune.sunvox',
    'third-party/sunvox_sources-master/sunvox_api_examples/interactive_sound/make/tune.sunvox',
  ])('draws every cell of %s as the SunVox library reports the event', { timeout: 60000 }, async (song) => {
    const bytes = new Uint8Array(songBuffer(song));
    sunvox._sv_close_slot(0);
    sunvox._sv_open_slot(0);
    const at = sunvox._malloc(bytes.length);
    sunvox.HEAPU8.set(bytes, at);
    expect(sunvox._sv_load_from_memory(0, at, bytes.length)).toBe(0);
    const event = (pattern: number, track: number, line: number) =>
      [0, 1, 2, 3, 4].map((column) => sunvox._sv_get_pattern_event(0, pattern, track, line, column));

    let events = 0, firstLine = 0;
    for (let p = 0; p < sunvox._sv_get_number_of_patterns(0); p++) {
      const lines = sunvox._sv_get_pattern_lines(0, p);
      if (lines <= 0) continue;
      firstLine = Math.min(firstLine, sunvox._sv_get_pattern_x(0, p));
      for (let t = 0; t < sunvox._sv_get_pattern_tracks(0, p); t++) for (let l = 0; l < lines; l++) {
        const ev = event(p, t, l);
        if (ev.some((value) => value)) events++;
      }
    }
    expect(events).toBeGreaterThan(10);

    vi.mocked(notify.warning).mockClear();
    await openSong({ kind: 'bytes', name: song.split('/').pop()!, bytes: songBuffer(song) }, { origin: 'mcp' });
    const { patterns, patternOrder } = useTrackerStore.getState();
    const wrong: string[] = [];
    const seen = new Set<string>();
    let shownEvents = 0, start = firstLine;
    patternOrder.forEach((index, position) => {
      const pattern = patterns[index];
      pattern.channels.forEach((channel, c) => {
        const source = channel.channelMeta?.sunvoxSource;
        if (source) expect(sunvox._sv_get_pattern_x(0, source.pattern) + source.line).toBe(start); // row 0 is this song line
        channel.rows.forEach((cell, row) => {
          // A slice can run past the end of the pattern it shows: no event there.
          const ev = source && source.line + row < source.lines ? event(source.pattern, source.track, source.line + row) : [0, 0, 0, 0, 0];
          if (source && ev.some((value) => value)) {
            shownEvents++;
            seen.add(`${source.pattern}:${source.track}:${source.line + row}`);
          }
          const digits = channel.channelMeta?.instrumentDigits;
          const shown = gridText(cell, channel.channelMeta?.volumeHex, digits);
          const text = sunVoxText(ev, digits);
          if (shown !== text) wrong.push(`position ${position} channel ${c + 1} row ${row}: grid "${shown}", SunVox "${text}"`);
        });
      });
      start += pattern.length;
    });
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(shownEvents).toBe(events); // every event of every pattern is on the grid,
    expect(seen.size).toBe(events); // each one once
    expect(vi.mocked(notify.warning).mock.calls.map((call) => String(call[0])).filter((text) => text.includes('SunVox events'))).toEqual([]);
  });

  it.each([
    'public/data/songs/sunvox/last blow.sunvox',
    'public/sunvox/test-tune.sunvox',
    'third-party/sunvox_sources-master/sunvox_api_examples/interactive_sound/make/tune.sunvox',
  ])('draws a border where each pattern of %s starts and ends, and none where only another lane is cut', { timeout: 60000 }, async (song) => {
    await openSong({ kind: 'bytes', name: song.split('/').pop()!, bytes: songBuffer(song) }, { origin: 'mcp' });
    const inFile = patternsInFile(songBuffer(song)).filter((p) => p.lines > 0)
      .flatMap((p) => Array.from({ length: p.tracks }, () => [p.x, p.x + p.lines]).flat());

    const { patterns, patternOrder } = useTrackerStore.getState();
    const drawn: number[] = [];
    let next: number | undefined, uncut = 0;
    for (const index of patternOrder) {
      const pattern = patterns[index], ruler = sunVoxRowNumbers(pattern)!;
      expect(ruler[0]).toBe(next ?? ruler[0]); // the ruler runs on from one position to the next
      next = ruler[0] + ruler.length;
      for (const channel of pattern.channels) {
        const source = channel.channelMeta?.sunvoxSource;
        const edges = sunVoxPatternEdges(source, pattern.length) ?? [];
        drawn.push(...edges.map((row) => ruler[0] + row));
        if (source && !edges.includes(0)) uncut++;
      }
    }
    const sorted = (lines: number[]) => [...lines].sort((a, b) => a - b);
    expect(sorted(drawn)).toEqual(sorted(inFile));
    if (song === SONG) expect(uncut).toBeGreaterThan(0);
  });

  it('writes an edit in a pattern that starts later than its neighbour to the ruler line it was made on', { timeout: 60000 }, async () => {
    await openSong({ kind: 'bytes', name: 'last blow.sunvox', bytes: songBuffer(SONG) }, { origin: 'mcp' });
    const store = useTrackerStore.getState;
    const project = () => SunVoxEngine.getInstance().getPatterns(getSharedSunVoxHandle());
    const lanes = (p: number) => store().patterns[p].channels.map((ch, c) => ({ c, source: ch.channelMeta?.sunvoxSource }));
    const position = store().patterns.findIndex((_, p) => lanes(p).some((l) => l.source?.line === 0) && lanes(p).some((l) => l.source && l.source.line > 0));
    expect(position).toBeGreaterThan(0);
    const later = lanes(position).find((l) => l.source?.line === 0)!, earlier = lanes(position).find((l) => l.source && l.source.line > 0)!;
    const row = 2, line = sunVoxRowNumbers(store().patterns[position])![row];
    store().setCurrentPattern(position);
    store().setCell(later.c, row, { note: 31 });
    store().setCell(earlier.c, row, { note: 33 });
    await vi.waitFor(async () => {
      const at = async ({ source }: typeof later) => {
        const p = (await project()).find((q) => q.patIndex === source!.pattern)!;
        return p.notes[source!.track][line - p.x].note;
      };
      expect([await at(later), await at(earlier)]).toEqual([31, 33]);
    }, { timeout: 5000 });
  });

  it('leaves the tracker on a sub-view that TrackerView draws', () => {
    const source = readFileSync(resolve(ROOT, 'src/components/tracker/TrackerView.tsx'), 'utf8');
    const drawn = (mode: string) => source.includes(`viewMode === '${mode}' ? (`);
    expect(drawn(useUIStore.getState().trackerViewMode)).toBe(true);
    expect(TRACKER_SUB_VIEWS.filter((mode) => !drawn(mode))).toEqual([]);
  });

  it('sends an edit to the SunVox pattern, track and line the cell came from, column for column', () => {
    const cell = { note: 49, instrument: 7, volume: 0x56, effTyp: 0x03, eff: 0x4a, effTyp2: 0x12, eff2: 0x34 };
    const source = { pattern: 27, track: 1, line: 32, lines: 128 };
    expect(sunVoxPatternEvent(source, 4, cell, { note: 49, instrument: 7 }))
      .toEqual({ pat: 27, track: 1, line: 36, nn: 49, vv: -1, mm: 7, ccee: -1, xxyy: -1 });
    expect(sunVoxPatternEvent(source, 4, cell, { volume: 0x56, eff2: 0x34 }))
      .toEqual({ pat: 27, track: 1, line: 36, nn: -1, vv: 0x56, mm: -1, ccee: 0x034a, xxyy: 0x1234 });
    expect(sunVoxPatternEvent(source, 96, cell, { note: 49 })).toBeNull();
    expect(sunVoxPatternEvent(undefined, 0, cell, { note: 49 })).toBeNull();
  });

  it('shows an edit in every copy of a cloned pattern and plays it, bulk edits and undo included', { timeout: 60000 }, async () => {
    await openSong({ kind: 'bytes', name: 'last blow.sunvox', bytes: songBuffer(SONG) }, { origin: 'mcp' });
    const store = useTrackerStore.getState;
    // The grid and the project the worklet plays, cell for cell.
    const differences = async () => {
      const project = new Map((await SunVoxEngine.getInstance().getPatterns(getSharedSunVoxHandle())).map((p) => [p.patIndex, p]));
      return store().patterns.flatMap((pattern, p) => pattern.channels.flatMap((channel, c) => {
        const source = channel.channelMeta?.sunvoxSource;
        if (!source) return [];
        return channel.rows.flatMap((cell, row) => {
          if (source.line + row >= source.lines) return [];
          const shown = gridText(cell, true), played = gridText(sunVoxEventToCell(project.get(source.pattern)!.notes[source.track][source.line + row]), true);
          return shown === played ? [] : [`pattern ${p} channel ${c} row ${row}: grid "${shown}", SunVox "${played}"`];
        });
      }));
    };
    const inStep = () => vi.waitFor(async () => expect((await differences()).slice(0, 5)).toEqual([]), { timeout: 5000 });
    const grid = () => store().patterns.map((p) => p.channels.map((ch) => ch.rows.map((cell) => gridText(cell, true))));
    await inStep();

    // A track with notes whose SunVox pattern is on the song line more than once.
    const project = await SunVoxEngine.getInstance().getPatterns(getSharedSunVoxHandle());
    const parents = new Set(project.map((p) => p.cloneOf).filter((p) => p >= 0));
    const all = store().patterns.flatMap((pattern, p) => pattern.channels.map((channel, c) => ({ p, c, channel, source: channel.channelMeta?.sunvoxSource })));
    const from = all.find(({ channel, source }) => source && parents.has(source.pattern) && channel.rows.some((cell) => cell.note > 0 && cell.note < 97))!;
    const parent = from.source!.pattern;
    const copies = project.filter((p) => p.cloneOf === parent).map((p) => p.patIndex);
    expect(copies.length).toBeGreaterThan(0);
    const original = grid();
    const changedPatterns = () => new Set(all.filter(({ p, c }) => grid()[p][c].join() !== original[p][c].join()).map(({ source }) => source!.pattern));

    store().setCurrentPattern(from.p);
    store().setCell(from.c, 1, { note: 30, instrument: 2, volume: 0x41 });
    expect([...changedPatterns()].sort()).toEqual([parent, ...copies].sort());
    await inStep();
    store().undoEdit();
    expect(grid()).toEqual(original);
    await inStep();

    store().clearChannel(from.c);
    expect([...changedPatterns()].sort()).toEqual([parent, ...copies].sort());
    await inStep();
    store().undoEdit();
    expect(grid()).toEqual(original);
    await inStep();
    store().redoEdit();
    await inStep();
  });

  it("silences a module in SunVox once its instrument is another synth, so each note sounds once", { timeout: 60000 }, async () => {
    await openSong({ kind: 'bytes', name: 'last blow.sunvox', bytes: songBuffer(SONG) }, { origin: 'mcp' });
    // Module 1 is an Analog generator, module 4 a MetaModule.
    const levels = async () => {
      renderBlock();
      const graph = await SunVoxEngine.getInstance().getModuleGraph(getSharedSunVoxHandle());
      return [1, 4].map((id) => graph.find((m) => m.id === id)!.controls.find((c) => c.name === 'Volume')!.value);
    };
    const swap = (synthType: 'TB303' | 'SunVoxModular') => useInstrumentStore.setState((state) => ({
      instruments: state.instruments.map((i) => ([1, 4].includes(i.sunvox?.noteTargetModuleId ?? -1) ? { ...i, synthType } : i)),
    }));
    const before = await levels();
    expect(Math.min(...before)).toBeGreaterThan(0);
    swap('TB303');
    expect(await levels()).toEqual([0, 0]);
    SunVoxEngine.getInstance().play(getSharedSunVoxHandle()); // a new start, and the mutes it sends, in one block
    useMixerStore.getState().reapplyAllMutes();
    expect(await levels()).toEqual([0, 0]);
    SunVoxEngine.getInstance().stop(getSharedSunVoxHandle());
    swap('SunVoxModular');
    expect(await levels()).toEqual(before);
  });

  it('plays each note a MultiSynth passes on once on every swapped synth behind it, and ends it', { timeout: 60000 }, async () => {
    await openSong({ kind: 'bytes', name: 'last blow.sunvox', bytes: songBuffer(SONG) }, { origin: 'mcp' });
    await vi.waitFor(() => expect(sunVoxNotesThroughMultiSynth(6, 49, 0).map((n) => n.moduleId).sort()).toEqual([1, 10, 17]));
    // Module 6 "Piano" is a MultiSynth: it plays the Analog generator 1, the Sampler 17 and, by MultiSynth 8, generator 10.
    const swapped = useInstrumentStore.getState().instruments
      .filter((i) => [1, 17].includes(i.sunvox?.noteTargetModuleId ?? -1)).map((i) => ({ ...i, synthType: 'TB303' as const }));
    expect(swapped).toHaveLength(2);

    const sounding = new Map<string, string>();
    const started: string[] = [];
    let now = 0;
    Object.assign(getToneEngine(), {
      triggerNote: (id: number, note: string, _d: number, _t: number, velocity: number, _c: unknown, _a: boolean, _s: boolean, ch: number, _p: unknown, _o: unknown, nna = 0) => {
        if (nna === 0) for (const key of [...sounding.keys()]) if (key.endsWith(`:${ch}`)) sounding.delete(key); // ToneEngine cuts the channel
        sounding.set(`${id}:${ch}`, note);
        started.push(`${now}:${ch}:${id}:${note}:${velocity > 0}`);
      },
      triggerNoteRelease: (id: number, note: string, _t: number, _c: unknown, ch: number) => { if (sounding.get(`${id}:${ch}`) === note) sounding.delete(`${id}:${ch}`); },
      triggerNoteCut: (id: number, note: string, _t: number, _c: unknown, ch: number) => { if (sounding.get(`${id}:${ch}`) === note) sounding.delete(`${id}:${ch}`); },
    });
    const { patterns, patternOrder } = useTrackerStore.getState();
    const gain = { setValueAtTime() {}, cancelScheduledValues() {}, linearRampToValueAtTime() {}, value: 1 };
    const coordinator = { songPos: 0, pattPos: 0, context: {}, stateRing: {} };
    const replayer = Object.assign(Object.create(TrackerReplayer.prototype) as object, {
      song: { songPositions: patternOrder }, flow: flowRules({ format: 'SunVox' as TrackerFormat }), coordinator, speed: 6, _bpm: 125, _sunvoxRouted: new Map(),
      instrumentMap: new Map(swapped.map((i) => [i.id, i])), _replacedInstruments: new Set(swapped.map((i) => i.id)),
      channels: patterns[0].channels.map(() => ({ instrument: null, volume: 64, lastPlayedNoteName: null, playerPool: [], gainNode: { gain } })),
      isChannelMuted: () => false, scheduleChannelMeter: () => {}, routeRowToChip: () => {}, stepFurnaceTicksForRow: () => {},
      furnaceTick: { holdsNote: () => false },
    }) as unknown as { fireHybridNotesForRow(time: number): void };

    const expected: string[] = [];
    const wrong: string[] = [];
    patternOrder.forEach((index, position) => {
      for (let row = 0; row < patterns[index].length; row++) {
        now = position * 1000 + row;
        coordinator.songPos = position;
        coordinator.pattPos = row;
        replayer.fireHybridNotesForRow(now);
        patterns[index].channels.forEach((channel, ch) => {
          const cell = channel.rows[row];
          const pitched = cell.note >= 1 && cell.note <= 96 && !!cell.instrument;
          const name = !pitched ? '' : `${NOTE_NAMES[(cell.note - 1) % 12].replace('-', '')}${Math.floor((cell.note - 1) / 12)}`;
          const targets = !pitched ? [] : cell.instrument === 7 ? swapped.map((i) => i.id) : swapped.filter((i) => i.id === cell.instrument).map((i) => i.id);
          for (const id of targets) expected.push(`${now}:${ch}:${id}:${name}:true`);
          const on = swapped.filter((i) => sounding.has(`${i.id}:${ch}`)).map((i) => i.id);
          if ((pitched || cell.note === 97) && on.join() !== targets.join()) wrong.push(`${now} channel ${ch}: sounds ${on}, SunVox plays ${targets}`);
        });
      }
    });
    expect(expected.length).toBeGreaterThan(300);
    expect(started.sort()).toEqual(expected.sort());
    expect(wrong.slice(0, 10)).toEqual([]);
  });

  it('maps a note through a MultiSynth as the SunVox library does', () => {
    const slot = 1;
    sunvox._sv_open_slot(slot);
    const out = sunvox._malloc(256 * 8), data = sunvox._malloc(257 * 4);
    const render = () => { for (let i = 0; i < 4; i++) sunvox._sv_audio_callback(out, 256, 0, sunvox._sv_get_ticks()); };
    const build = (type: string) => {
      const name = sunvox._malloc(type.length + 1);
      sunvox.HEAPU8.set([...new TextEncoder().encode(type), 0], name);
      sunvox._sv_lock_slot(slot);
      const id = sunvox._sv_new_module(slot, name, name, 0, 0, 0);
      sunvox._sv_unlock_slot(slot);
      expect(id).toBeGreaterThan(0);
      return id;
    };
    const wire = (from: number, to: number) => { sunvox._sv_lock_slot(slot); sunvox._sv_connect_module(slot, from, to); sunvox._sv_unlock_slot(slot); };
    const set = (module: number, ctl: number, value: number) => { sunvox._sv_set_module_ctl_value(slot, module, ctl, value, 0); render(); };
    // The note and velocity that leave the MultiSynth drive the volume (0..1024) of an Amplifier each.
    const [ms, pitch, velocity, pitchAmp, velocityAmp] = ['MultiSynth', 'Pitch2Ctl', 'Velocity2Ctl', 'Amplifier', 'Amplifier'].map(build);
    wire(ms, pitch); wire(ms, velocity); wire(pitch, pitchAmp); wire(velocity, velocityAmp);
    set(pitch, 0, 1); set(pitch, 2, 0); set(pitch, 3, 128); set(pitch, 6, 1); set(velocity, 4, 1); // Mode 1 = pitch: 8 steps a semitone from note 1; OUT controller 1 = Volume
    const NAMES = ['Transpose', 'Random pitch', 'Velocity', 'Finetune', 'Random phase', 'Random velocity', 'Phase', 'Curve2 influence'];
    const LENGTHS = [128, 257, 128];
    const curve = (index: number, at: (i: number) => number) => {
      new Float32Array(sunvox.HEAPU8.buffer, data, LENGTHS[index]).set(Array.from({ length: LENGTHS[index] }, (_, i) => at(i)));
      sunvox._sv_module_curve(slot, ms, index, data, LENGTHS[index], 1);
      render();
    };
    const flat = () => { curve(0, () => 1); curve(1, (i) => i / 256); curve(2, (i) => (i + 64) / 256); [128, 0, 256, 256, 0, 0, 0, 256].forEach((v, c) => set(ms, c, v)); };
    const settings: [string, () => void][] = [
      ['neutral', () => {}],
      ['transpose and finetune', () => { set(ms, 0, 140); set(ms, 3, 512); }],
      ['velocity', () => set(ms, 2, 100)],
      ['key split', () => { curve(0, (i) => (i < 60 ? 1 : 0)); set(ms, 0, 135); }],
      ['inverted velocity, half influence', () => { curve(1, (i) => 1 - i / 256); set(ms, 7, 128); }],
      ['key split behind a pitch curve', () => { curve(0, (i) => (i < 60 ? 1 : 0)); curve(2, (i) => (i < 40 ? i + 64 : 164) / 256); }],
      ['static pitch', () => curve(2, () => (60 + 64) / 256)],
    ];
    const wrong: string[] = [];
    for (const [name, apply] of settings) {
      flat();
      apply();
      const module = {
        id: ms, name: '', typeName: 'MultiSynth', flags: 0, inputs: [], outputs: [],
        controls: NAMES.map((ctl, c) => ({ name: ctl, min: 0, max: 0, type: 0, group: 0, value: sunvox._sv_get_module_ctl_value(slot, ms, c, 0) })),
        curves: LENGTHS.map((length, c) => { sunvox._sv_module_curve(slot, ms, c, data, length, 0); return Array.from(new Float32Array(sunvox.HEAPU8.buffer, data, length)); }),
      };
      for (const note of [1, 25, 49, 60, 61, 90]) for (const vv of [1, 33, 65, 129]) {
        sunvox._sv_send_event(slot, 0, note, vv, ms + 1, 0, 0);
        render();
        const heard = [pitchAmp, velocityAmp].map((amp) => sunvox._sv_get_module_ctl_value(slot, amp, 0, 0));
        const ours = throughMultiSynth(module, note, (vv - 1) / 128);
        if (Math.round(heard[0] / 8) + 1 !== ours.note || Math.abs(heard[1] / 1024 - ours.velocity) > 0.02) {
          wrong.push(`${name}, note ${note} velocity ${vv}: SunVox ${heard[0] / 8 + 1} ${heard[1] / 1024}, ours ${ours.note} ${ours.velocity}`);
        }
      }
    }
    sunvox._sv_close_slot(slot);
    expect(wrong).toEqual([]);
  });
});
