/**
 * SF2 editor keys match the original SID Factory II (component_track.cpp DoDelete/DoBackspace/DoInsert,
 * screen_edit.cpp F1/Escape/QuickSave, config.ini note and redo keys).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const transport = vi.hoisted(() => ({ playSong: vi.fn(() => true), stopPlayback: vi.fn(() => true), isPlaying: false }));
const file = vi.hoisted(() => ({ saveSong: vi.fn(() => true) }));
vi.mock('@/engine/keyboard/commands/transport', () => ({ playSong: transport.playSong, stopPlayback: transport.stopPlayback }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: file.saveSong }));
const engine = vi.hoisted(() => ({ queueSF2PlayFrom: vi.fn() }));
vi.mock('@/engine/sf2/SF2Engine', async (orig) => ({ ...(await orig<object>()), queueSF2PlayFrom: engine.queueSF2PlayFrom }));
vi.mock('@/stores/useTransportStore', () => ({ useTransportStore: { getState: () => ({ isPlaying: transport.isPlaying }) } }));

import { handleSF2KeyDown } from './SF2KeyboardHandler';
import { useSF2Store, type SF2SeqEvent, type SF2MusicData } from '@/stores/useSF2Store';
import { computeSF2PlaybackIndices } from '@/engine/sf2/SF2Engine';

const E = (note: number): SF2SeqEvent => ({ note, instrument: 0x80, command: 0x80 });
const EMPTY = E(0);

function key(k: string, mods: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'shiftKey' | 'metaKey'>> = {}): void {
  handleSF2KeyDown({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: null, preventDefault: () => {}, ...mods } as unknown as KeyboardEvent);
}
const seq = () => useSF2Store.getState().sequences.get(0)!.map((e) => e.note);
const row = () => useSF2Store.getState().cursor.row;

beforeEach(() => {
  transport.isPlaying = false;
  vi.clearAllMocks();
  useSF2Store.setState({
    sequences: new Map([[0, [E(1), E(2), E(3), E(4)]]]),
    orderLists: [{ entries: [{ seqIdx: 0, transpose: 0xA0 }], loopIndex: 0, hasLoop: true }],
    orderCursor: 0, trackCount: 1, cursor: { row: 1, channel: 0, column: 2, digit: 0 },
    markStart: null, markEnd: null, undoStack: [], redoStack: [], currentOctave: 3, currentInstrument: 0, editStep: 1,
  });
});

describe('SF2 keys match the original editor', () => {
  it('Delete removes the row, shifts up and keeps the length', () => {
    key('Delete');
    expect(seq()).toEqual([1, 3, 4, 0]);
  });
  it('Ctrl+Delete removes the row and shrinks the sequence', () => {
    key('Delete', { ctrlKey: true });
    expect(seq()).toEqual([1, 3, 4]);
  });
  it('Delete with a mark erases the marked rows and drops the mark', () => {
    useSF2Store.setState({ markStart: 1, markEnd: 2 });
    key('Delete');
    expect(seq()).toEqual([1, 0, 0, 4]);
    expect(useSF2Store.getState().markStart).toBeNull();
  });
  it('Backspace deletes the row above, moves up, keeps the length; row 0 does nothing', () => {
    useSF2Store.setState({ cursor: { row: 2, channel: 0, column: 2, digit: 0 } });
    key('Backspace');
    expect(seq()).toEqual([1, 3, 4, 0]);
    expect(row()).toBe(1);
    useSF2Store.setState({ cursor: { row: 0, channel: 0, column: 2, digit: 0 } });
    key('Backspace');
    expect(seq()).toEqual([1, 3, 4, 0]);
  });
  it('Ctrl+Backspace deletes the row above and shrinks', () => {
    key('Backspace', { ctrlKey: true });
    expect(seq()).toEqual([2, 3, 4]);
    expect(row()).toBe(0);
  });
  it('Insert keeps the length; Ctrl+Insert grows', () => {
    key('Insert');
    expect(seq()).toEqual([1, 0, 2, 3]);
    key('Insert', { ctrlKey: true });
    expect(seq()).toEqual([1, 0, 0, 2, 3]);
  });
  it('piano keys , l . enter the next octave C, C#, D', () => {
    const base = 1 + 3 * 12;
    for (const [k, off] of [[',', 12], ['l', 13], ['.', 14]] as const) {
      useSF2Store.setState({ cursor: { row: 0, channel: 0, column: 2, digit: 0 } });
      key(k);
      expect(useSF2Store.getState().sequences.get(0)![0]).toEqual({ ...EMPTY, note: base + off });
    }
  });
  it('Ctrl+X redoes', () => {
    key('Delete');
    key('z', { ctrlKey: true });
    expect(seq()).toEqual([1, 2, 3, 4]);
    key('x', { ctrlKey: true });
    expect(seq()).toEqual([1, 3, 4, 0]);
  });
  it('F1 plays from start, or stops when playing; Escape stops', () => {
    key('F1');
    expect(transport.playSong).toHaveBeenCalledTimes(1);
    transport.isPlaying = true;
    key('F1');
    expect(transport.stopPlayback).toHaveBeenCalledTimes(1);
    key('Escape');
    expect(transport.stopPlayback).toHaveBeenCalledTimes(2);
  });
  it('F2 / Shift+F2 / Ctrl+F2 / Cmd+F2 play from marker, sequence top, cursor; stop when playing', () => {
    useSF2Store.setState({
      sequences: new Map([[0, [E(1), E(2), E(3), E(4)]], [1, [E(5), E(6), E(7)]]]),
      orderLists: [{ entries: [{ seqIdx: 0, transpose: 0xA0 }, { seqIdx: 1, transpose: 0xA0 }], loopIndex: 0, hasLoop: true }],
      orderCursor: 1, cursor: { row: 2, channel: 0, column: 2, digit: 0 },
      playMarkers: [{ orderPos: 1, eventPos: 1, isSet: true }], selectedMarker: 0,
    });
    key('F2');
    key('F2', { shiftKey: true });
    key('F2', { ctrlKey: true });
    key('F2', { metaKey: true });
    expect(engine.queueSF2PlayFrom.mock.calls.map((c) => c[0])).toEqual([5, 4, 6, 6]);
    expect(transport.playSong).toHaveBeenCalledTimes(4);
    transport.isPlaying = true;
    key('F2', { shiftKey: true });
    expect(transport.stopPlayback).toHaveBeenCalledTimes(1);
    expect(engine.queueSF2PlayFrom).toHaveBeenCalledTimes(4);
  });
  it('computeSF2PlaybackIndices finds order-list and sequence read positions like PostInitSetPlaybackIndices', () => {
    const ram = new Uint8Array(0x10000);
    const put = (a: number, b: number[]) => ram.set(b, a);
    put(0x1000, [0x00]); put(0x1001, [0x20]); // order list ptr -> $2000
    put(0x1010, [0x00, 0x00]); put(0x1020, [0x30, 0x31]); // seq ptrs -> $3000, $3100
    put(0x2000, [0xA0, 0x00, 0xA2, 0x01, 0xFF, 0x00]);
    put(0x3000, [0xA1, 0x81, 0x10, 0x11, 0x7F]); // 2 events, 2 rows each
    put(0x3100, [0x80, 0x20, 0x21, 0x22, 0x7F]); // 3 events, 1 row each
    const music = { trackCount: 1, orderListPtrsLo: 0x1000, orderListPtrsHi: 0x1001, sequencePtrsLo: 0x1010, sequencePtrsHi: 0x1020 } as SF2MusicData;
    const at = (pos: number) => computeSF2PlaybackIndices((a) => ram[a], music, pos)![0];
    expect(at(5)).toEqual({ orderListIndex: 0, currentSequence: 1, currentTranspose: 2, sequenceIndex: 2, currentSequenceEventDuration: 0, tickCounter: 0, nextInstrument: 0xA1, sequenceInUse: true });
    expect(at(1)).toMatchObject({ orderListIndex: 2, currentSequence: 0, currentTranspose: 0, sequenceIndex: 3, currentSequenceEventDuration: 1, tickCounter: 1, nextInstrument: 0xA1 });
    expect(at(7)).toMatchObject({ currentSequence: 0, sequenceIndex: 0, tickCounter: 0 }); // wraps into the loop
  });
  it('Ctrl+S saves the song', () => {
    key('s', { ctrlKey: true });
    expect(file.saveSong).toHaveBeenCalledTimes(1);
  });
});
