/**
 * An Amiga Hybrid instrument had only a volume knob on a MIDI controller, so no other knob could be recorded from one, and
 * MIDI Learn offered the TB-303 knobs only. The messages here go in where the MIDI port hands them over.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => { throw new Error('no audio'); },
  peekTrackerReplayer: () => null,
}));

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { TrackerCell } from '@/types';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { ToneEngine } from '@/engine/ToneEngine';
import { HYBRID_PARAMS, type HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { MIDILearnModal } from '@/components/midi/MIDILearnModal';
import { FutureComposerEngine } from '@/engine/futurecomposer/FutureComposerEngine';
import { applyWholeSongAutomation } from '@/engine/wholeSongAutomation';
import { encodeFCVolEnvelope } from '@/engine/uade/chipRamEncoders';
import { parseFCFile } from '@/lib/import/formats/FCParser';
import type { FCConfig } from '@/types/instrument';
import { useAutomationRecording } from '@/hooks/useAutomationRecording';
import { useMIDIActions } from '@/hooks/useMIDIActions';
import { parseAmigaHybridFile } from '@/lib/import/formats/AmigaHybridParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { getCCMapManager } from '@/midi/CCMapManager';
import { setupInstrumentSelectionSync } from '@/midi/instrumentSelectionWiring';
import { getMIDIManager } from '@/midi/MIDIManager';
import type { MIDIMessageHandler } from '@/midi/types';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useTransportStore } from '@/stores/useTransportStore';

const FILE = readFileSync(resolve('public/data/songs/amiga-hybrid/test-song.hyb'));
const SET = 0x10, CH = 0;
const EMPTY = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
const KINDS: Array<[string, HybridKind]> = [['sample', 0], ['subtractive', 1], ['acid', 2], ['frozen', 3]];

const handlers: MIDIMessageHandler[] = [];
const turn = (cc: number, value: number): void => {
  handlers.forEach((handle) => handle({ type: 'cc', channel: 0, cc, value, data: new Uint8Array([0xb0, cc, value]), timestamp: 0 } as never, 'test'));
};
const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 40); });
let song: Awaited<ReturnType<typeof parseAmigaHybridFile>>;
let restoreFetch = (): void => {};
let stopSync = (): void => {};

const patch = () => useInstrumentStore.getState().instruments[0].amigaHybrid!;
const cells = (): TrackerCell[] => useTrackerStore.getState().patterns[song.songPositions[0]].channels[CH].rows;
const commandsAt = (row: number): number[][] => { const c = cells()[row]; return c.effTyp ? [[c.effTyp, c.eff, c.eff2 ?? 0]] : []; };
const ofKind = (kind: HybridKind) => HYBRID_PARAMS[kind].filter((def) => def.bit === undefined);

/** The song with an empty first pattern but for one note, and its first instrument of this kind. */
async function load(kind: HybridKind): Promise<void> {
  useAutomationStore.getState().reset();
  const [first, ...rest] = structuredClone(song.instruments);
  useInstrumentStore.setState({ instruments: [{ ...first, amigaHybrid: { ...first.amigaHybrid!, kind } }, ...rest], currentInstrumentId: first.id });
  useFormatStore.setState({ amigaHybridFileData: song.amigaHybridFileData ?? null });
  const patterns = structuredClone(song.patterns);
  patterns[song.songPositions[0]].channels.forEach((c, i) => {
    c.rows = c.rows.map((_, row) => ({ ...EMPTY, ...(i === CH && row === 0 ? { note: 37, instrument: first.id } : {}) }));
  });
  useTrackerStore.setState({ patterns, patternOrder: [...song.songPositions], currentPatternIndex: song.songPositions[0], currentPositionIndex: 0 });
  useTransportStore.setState({ isPlaying: true, currentRow: 4 });
  await settled();
  useMIDIStore.getState().setKnobPage(0);
}

beforeAll(async () => {
  vi.spyOn(ToneEngine, 'getInstance').mockReturnValue(new Proxy({}, { get: () => () => [] }) as never);
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  song = await parseAmigaHybridFile(FILE.buffer.slice(FILE.byteOffset, FILE.byteOffset + FILE.length) as ArrayBuffer, 'test-song.hyb');
  setGridBaseline(baselineOf(song.patterns));
  const manager = getMIDIManager();
  vi.spyOn(manager, 'isSupported').mockReturnValue(true);
  vi.spyOn(manager, 'init').mockResolvedValue(true);
  vi.spyOn(manager, 'addMessageHandler').mockImplementation((handler) => { handlers.push(handler); });
  await useMIDIStore.getState().init();
  getCCMapManager().init();
  stopSync = setupInstrumentSelectionSync();
}, 60000);
afterAll(() => { stopSync(); restoreFetch(); vi.restoreAllMocks(); });
beforeEach(() => { renderHook(() => useAutomationRecording()); renderHook(() => useMIDIActions()); });
afterEach(() => {
  cleanup();
  useAutomationStore.getState().setRecordMode(false);
  useTransportStore.setState({ isPlaying: false });
  getCCMapManager().getAllMappings().forEach((m) => getCCMapManager().removeMapping(m.id));
});

describe('a controller turned while recording', () => {
  it.each(KINDS)('writes every knob of a %s patch into the pattern', async (_name, kind) => {
    const defs = ofKind(kind);
    for (let i = 0; i < defs.length; i++) {
      if (i % 8 === 0) {
        await load(kind);
        useAutomationStore.getState().setRecordMode(true);
        await settled();
        useMIDIStore.getState().setKnobPage(i / 8);
      }
      const def = defs[i], row = 4 + (i % 8);
      expect(useMIDIStore.getState().nksKnobAssignments[i % 8]?.param).toBe(`amigaHybrid.${def.key}`);
      useTransportStore.setState({ currentRow: row });
      const before = patch().params[def.offset];
      turn(70 + (i % 8), before === (def.max & 0xff) ? 0 : 127);
      await settled();
      const stored = patch().params[def.offset];
      expect(stored, def.key).not.toBe(before);
      expect(commandsAt(row), def.key).toEqual([[SET, def.offset, stored]]);
    }
  }, 60000);

  it('writes nothing while recording is off, and still turns the knob', async () => {
    await load(1);
    const before = patch().params[0];
    turn(70, before === 255 ? 0 : 127);
    await settled();
    expect(patch().params[0]).not.toBe(before);
    expect(cells().flatMap((_, row) => commandsAt(row))).toEqual([]);
  });
});

/** Controller, knob, its largest value in the replayer, its page. Four of these were on the controller before, no envelope knob was. */
const FC_KNOBS: Array<[page: number, cc: number, key: keyof FCConfig, max: number]> = [
  [0, 70, 'synthSpeed', 15], [0, 71, 'vibSpeed', 63], [0, 72, 'vibDepth', 63], [0, 73, 'vibDelay', 255],
  [1, 70, 'atkLength', 255], [1, 71, 'atkVolume', 64], [1, 72, 'decLength', 255], [1, 73, 'decVolume', 64], [1, 74, 'sustVolume', 64], [1, 75, 'relLength', 255],
];

describe('a Future Composer song', () => {
  const setVolBytes = vi.fn();
  const fcSong = () => {
    const file = readFileSync(resolve('public/data/songs/future-composer-1.4/starglide1.fc'));
    return parseFCFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer, 'starglide1.fc');
  };
  const play = (id: number, key: string, value: number) => applyWholeSongAutomation(id, `fc.${key}`, value, 'FutureComposerWasmSynth');
  async function loadFC() {
    const { instruments, patterns, songPositions } = fcSong();
    useAutomationStore.getState().reset();
    useFormatStore.setState({ amigaHybridFileData: null });
    useInstrumentStore.setState({ instruments, currentInstrumentId: instruments[0].id });
    useTrackerStore.setState({ patterns, patternOrder: [...songPositions], currentPatternIndex: songPositions[0], currentPositionIndex: 0 });
    useTransportStore.setState({ isPlaying: true, currentRow: 4 });
    await settled();
    return instruments[0];
  }
  beforeEach(() => {
    vi.spyOn(FutureComposerEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(FutureComposerEngine, 'getInstance').mockReturnValue({ setVolBytes } as never);
  });

  it.each(FC_KNOBS)('page %i controller %i turns and records %s, and the lane plays the same bytes', async (page, cc, key, max) => {
    const loaded = await loadFC();
    useAutomationStore.getState().setRecordMode(true);
    await settled();
    useMIDIStore.getState().setKnobPage(page);
    expect(useMIDIStore.getState().nksKnobAssignments[cc - 70]?.param).toBe(`fc.${key}`);
    for (const value of loaded.fc![key] === max ? [64, 0] : [64, 127]) {
      setVolBytes.mockClear();
      turn(cc, value);
      await settled();
      const now = useInstrumentStore.getState().instruments[0].fc!;
      expect(now[key]).toBe(Math.round((value / 127) * max));
      const heard = setVolBytes.mock.lastCall;
      expect(heard).toBeDefined();
      const lane = useAutomationStore.getState().curves.find((c) => c.parameter === `fc.${key}`)!;
      expect(lane.points).toHaveLength(1);
      useInstrumentStore.setState((s) => { s.instruments[0].fc = { ...loaded.fc! }; });
      setVolBytes.mockClear();
      expect(play(loaded.id, key, lane.points[0].value)).toBe(true);
      expect(setVolBytes.mock.lastCall).toEqual(heard);
    }
  });

  it('two envelope lanes play together', async () => {
    const { id, fc } = await loadFC();
    play(id, 'atkVolume', 1);
    play(id, 'decVolume', 0.25);
    expect(setVolBytes.mock.lastCall?.[2]).toEqual(Array.from(encodeFCVolEnvelope({ ...fc!, atkVolume: 64, decVolume: 16 })));
  });
});

describe('MIDI Learn', () => {
  /** Press Learn beside a knob of the current instrument in the dialog, then move a controller. */
  async function learn(label: string, cc: number): Promise<void> {
    const dialog = render(<MIDILearnModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByText('Parameters'));
    fireEvent.click(screen.getByText(/^Current Instrument/));
    const row = screen.getAllByText(label).at(-1)!.parentElement!.parentElement!; // the TB-303 list above has the same words
    fireEvent.click(row.querySelector('button')!);
    turn(cc, 1);
    await settled();
    dialog.unmount();
  }

  it('gives a knob to any controller, and that one is recorded; the knob bank leaves the controller alone', async () => {
    await load(2);
    const volume = patch().params[0];
    const cutoff = HYBRID_PARAMS[2].find((d) => d.key === 'cutoff')!;
    await learn('Cutoff', 70); // 70 is the first bank knob: Volume
    useAutomationStore.getState().setRecordMode(true);
    await settled();
    useTransportStore.setState({ currentRow: 6 });
    const before = patch().params[cutoff.offset];
    turn(70, before > 128 ? 0 : 127);
    await settled();
    const stored = patch().params[cutoff.offset];
    expect(stored).not.toBe(before);
    expect(patch().params[0]).toBe(volume);
    expect(commandsAt(6)).toEqual([[SET, cutoff.offset, stored]]);
  });

  it('a learned knob the current instrument lacks leaves the controller to the knob bank', async () => {
    await load(2);
    await learn('Accent', 70);
    await load(0); // a sample patch has no accent
    const before = patch().params[0];
    turn(70, before === 255 ? 0 : 127);
    await settled();
    expect(patch().params[0]).not.toBe(before);
  });
});
