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
import { sunVoxPatternEvent } from '@/lib/song/sunvoxTimeline';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { SunVoxEngine } from '@/engine/sunvox/SunVoxEngine';
import { getSharedSunVoxHandle } from '@/engine/sunvox-modular/SunVoxModularSynth';
import { useUIStore } from '@/stores/useUIStore';
import { TRACKER_SUB_VIEWS } from '@/stores/uiViews';
import { getNoteTable } from '@/engine/renderer/TrackerGLRenderer';
import { furnaceEffectText } from '@/lib/tracker/effectNotation';
import { notify } from '@/stores/useNotificationStore';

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

/** One event as SunVox's editor writes it (NN VV MM CCEE XXYY). `hidden`: a value the grid has no cell for. */
function sunVoxText([nn, vv, mm, ccee, xxyy]: number[]): { text: string; hidden: boolean } {
  const pitch = nn >= 1 && nn <= 96;
  return {
    hidden: (nn > 96 && nn !== 128) || mm > 0xff,
    text: [
      nn === 128 ? 'OFF' : pitch ? `${NOTE_NAMES[(nn - 1) % 12]}${Math.floor((nn - 1) / 12)}` : '---',
      vv ? hex(vv, 2) : '..', mm > 0 && mm <= 0xff ? hex(mm, 2) : '..',
      ccee ? hex(ccee, 4) : '....', xxyy ? hex(xxyy, 4) : '....',
    ].join(' '),
  };
}

/** A cell as TrackerGLRenderer draws it with hex numbers: note, volume, instrument, two effect columns. */
function gridText(cell: { note: number; instrument: number; volume: number; effTyp: number; eff: number; effTyp2?: number; eff2?: number }, volumeHex: boolean | undefined): string {
  const drawsVolume = volumeHex === true ? cell.volume !== 0 : cell.volume >= 0x10 && cell.volume <= 0x50;
  const effect = (type: number, value: number) => (type || value ? furnaceEffectText(type, value) : '....');
  return [
    getNoteTable(0)[cell.note], drawsVolume ? hex(cell.volume & 0xff, 2) : '..', cell.instrument ? hex(cell.instrument & 0xff, 2) : '..',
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
          if (cell.note || ctl) shown.push(eventKey(start + row, cell.note === 97 ? 128 : cell.note, ctl, ((cell.effTyp2 ?? 0) << 8) | (cell.eff2 ?? 0)));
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

    let events = 0, hidden = 0, firstLine = 0;
    for (let p = 0; p < sunvox._sv_get_number_of_patterns(0); p++) {
      const lines = sunvox._sv_get_pattern_lines(0, p);
      if (lines <= 0) continue;
      firstLine = Math.min(firstLine, sunvox._sv_get_pattern_x(0, p));
      for (let t = 0; t < sunvox._sv_get_pattern_tracks(0, p); t++) for (let l = 0; l < lines; l++) {
        const ev = event(p, t, l);
        if (ev.some((value) => value)) events++;
        if (sunVoxText(ev).hidden) hidden++;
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
          const shown = gridText(cell, channel.channelMeta?.volumeHex);
          const { text } = sunVoxText(ev);
          if (shown !== text) wrong.push(`position ${position} channel ${c + 1} row ${row}: grid "${shown}", SunVox "${text}"`);
        });
      });
      start += pattern.length;
    });
    expect(wrong.slice(0, 20)).toEqual([]);
    expect(wrong).toHaveLength(0);
    expect(shownEvents).toBe(events); // every event of every pattern is on the grid,
    expect(seen.size).toBe(events); // each one once
    expect(vi.mocked(notify.warning).mock.calls.map((call) => String(call[0])).filter((text) => text.includes('SunVox events'))).toEqual(
      hidden > 0 ? [expect.stringContaining(`${hidden} SunVox events`)] : []);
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
});
