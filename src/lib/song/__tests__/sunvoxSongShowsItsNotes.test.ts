/**
 * Owner, 2026-12-19: "sunvox show a blank pattern editor". The loader switched the tracker to a 'sunvox'
 * sub-view whose only renderer went away with the Pixi tree, so TrackerView drew nothing.
 * Opens the real song through openSong with the real worklet and the shipped SunVox library, and compares
 * the grid with the note bytes read from the file's own pattern chunks.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
import { useUIStore } from '@/stores/useUIStore';
import { TRACKER_SUB_VIEWS } from '@/stores/uiViews';

const SONG = 'public/data/songs/sunvox/last blow.sunvox';
const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;

beforeAll(() => {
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
      type Proc = { port: { onmessage: ((e: { data: unknown }) => unknown) | null } };
      let Processor!: new () => Proc;
      const nodePort = this.port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: unknown) => { void proc.port.onmessage?.({ data: m }); } };
      const scope: Record<string, unknown> = {
        AudioWorkletProcessor: class { port = { onmessage: null, postMessage: (m: unknown) => nodePort.onmessage?.({ data: m }) }; },
        registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
        sampleRate: 48000, currentTime: 0,
      };
      new Function(...Object.keys(scope), inlineWorkletImports(readFileSync(resolve(ROOT, 'public/sunvox/SunVox.worklet.js'), 'utf8'), 'sunvox'))(...Object.values(scope));
      const proc = new Processor();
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
          const ctl = cell.effTyp | ((cell.effTyp2 ?? 0) << 8);
          if (cell.note || ctl) shown.push(eventKey(start + row, cell.note === 97 ? 128 : cell.note, ctl, cell.effTyp ? cell.eff : cell.eff2 ?? 0));
        });
      }
      start += pattern.length;
    }
    expect(start).toBe(songEnd);
    expect(shown.sort()).toEqual(expected.sort());
  });

  it('leaves the tracker on a sub-view that TrackerView draws', () => {
    const source = readFileSync(resolve(ROOT, 'src/components/tracker/TrackerView.tsx'), 'utf8');
    const drawn = (mode: string) => source.includes(`viewMode === '${mode}' ? (`);
    expect(drawn(useUIStore.getState().trackerViewMode)).toBe(true);
    expect(TRACKER_SUB_VIEWS.filter((mode) => !drawn(mode))).toEqual([]);
  });

  it('sends an edit to the SunVox pattern, track, line and module the cell came from', () => {
    const cell = { note: 49, instrument: 2, volume: 64, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const source = { pattern: 27, track: 1, line: 32, lines: 128 };
    const moduleOf = (instrument: number) => (instrument === 2 ? 9 : undefined);
    expect(sunVoxPatternEvent(source, 4, cell, { note: 49, instrument: 2 }, moduleOf))
      .toEqual({ pat: 27, track: 1, line: 36, nn: 49, vv: -1, mm: 10, ccee: -1, xxyy: -1 });
    expect(sunVoxPatternEvent(source, 96, cell, { note: 49 }, moduleOf)).toBeNull();
    expect(sunVoxPatternEvent(undefined, 0, cell, { note: 49 }, moduleOf)).toBeNull();
  });
});
