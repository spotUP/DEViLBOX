import { describe, it, expect, vi, beforeEach } from 'vitest';

const transport = vi.hoisted(() => ({ ccPlayFrom: vi.fn(), stopPlayback: vi.fn(), saveSong: vi.fn() }));
vi.mock('@/engine/cheesecut/ccTransport', () => ({
  ccPlayFrom: transport.ccPlayFrom,
  ccStartFromMark: () => 'mark',
  ccStartFromBeginning: () => 'start',
  ccStartFromCursor: () => 'cursor',
}));
vi.mock('@/engine/keyboard/commands/transport', () => ({ stopPlayback: transport.stopPlayback }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: transport.saveSong }));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => 'cheesecutter' }));

import { handleCheeseCutterKey } from '../CheeseCutterKeyboardHandler';
import { useCheeseCutterStore, type CCSequenceRow } from '@/stores/useCheeseCutterStore';
import { useMixerStore } from '@/stores/useMixerStore';

const blank = (): CCSequenceRow => ({ instrument: -1, tied: false, note: 0, command: 0 });
const S = () => useCheeseCutterStore.getState();
const rows = () => S().sequences[0].rows;

function key(k: string, opts: Partial<KeyboardEventInit> = {}): boolean {
  return handleCheeseCutterKey(new KeyboardEvent('keydown', { key: k, ...opts }), true);
}

beforeEach(() => {
  vi.clearAllMocks();
  useCheeseCutterStore.setState({
    sequences: [{ rows: Array.from({ length: 8 }, blank) }],
    trackLists: [0, 1, 2].map(() => [{ sequence: 0, transpose: 0, isEnd: false }]) as never,
    cursor: { channel: 0, row: 0, column: 0, digit: 0 },
    orderCursor: 0, editStep: 1, currentOctave: 2, currentInstrument: 5,
    autoInsertInstrument: true, memValue: -1, playbackMark: [0, 0, 0], undoStack: [], redoStack: [],
  });
});

describe('CheeseCutter original keys', () => {
  it('Ctrl+Shift+digit solos and Ctrl+digit mutes through the mixer (single mute/solo state)', () => {
    useMixerStore.getState().resetChannelStrips();
    const M = () => useMixerStore.getState();
    key('@', { code: 'Digit2', ctrlKey: true, shiftKey: true });
    expect(M().channels[1].soloed).toBe(true);
    expect(M().isSoloing).toBe(true);
    key('@', { code: 'Digit2', ctrlKey: true, shiftKey: true });
    expect(M().isSoloing).toBe(false);
    key('1', { code: 'Digit1', ctrlKey: true });
    expect(M().channels[0].muted).toBe(true);
  });

  it('F1-F4: play from mark / start / cursor, stop', () => {
    key('F1'); key('F2'); key('F3'); key('F4');
    expect(transport.ccPlayFrom.mock.calls.map((c) => c[0])).toEqual(['mark', 'start', 'cursor']);
    expect(transport.stopPlayback).toHaveBeenCalledOnce();
  });

  it('F5 / F7 show the track list, F6 the sequences', () => {
    useCheeseCutterStore.setState({ seqView: 'sequence' });
    expect(key('F5')).toBe(true);
    expect(useCheeseCutterStore.getState().seqView).toBe('tracklist');
    key('F6');
    expect(useCheeseCutterStore.getState().seqView).toBe('sequence');
    key('F7');
    expect(useCheeseCutterStore.getState().seqView).toBe('tracklist');
  });

  it('octave keys - + / * < > clamp 0..6', () => {
    key('-'); expect(S().currentOctave).toBe(1);
    key('+'); key('>'); expect(S().currentOctave).toBe(3);
    key('/', { code: 'NumpadDivide' }); expect(S().currentOctave).toBe(2);
    for (let i = 0; i < 9; i++) key('*', { code: 'NumpadMultiply' });
    expect(S().currentOctave).toBe(6);
  });

  it('note entry with autoinsert, gate off / on, Space clears whole row', () => {
    key('q'); // value 15 = C one octave up
    expect(rows()[0]).toMatchObject({ note: 15 + 24, instrument: 5, tied: false });
    key(';'); key('z');
    expect(rows()[1]).toMatchObject({ note: 3 + 24, instrument: -1 });
    key('1'); expect(rows()[2]).toMatchObject({ note: 1, instrument: -1 });
    key('a'); expect(rows()[3]).toMatchObject({ note: 2 });
    useCheeseCutterStore.setState({ cursor: { channel: 0, row: 0, column: 0, digit: 0 } });
    useCheeseCutterStore.getState().setSequenceCell(0, 0, 'command', 0x12);
    key(' ');
    expect(rows()[0]).toEqual(blank());
  });

  it('instrument column: Space inserts last typed value, else clears', () => {
    useCheeseCutterStore.setState({ cursor: { channel: 0, row: 0, column: 1, digit: 0 } });
    key(' '); expect(rows()[0].instrument).toBe(-1);
    key('0'); key('7'); expect(rows()[1].instrument).toBe(7);
    key(' '); expect(rows()[2].instrument).toBe(7);
  });

  it('Backspace sets mark, Enter grabs instrument, comma toggles tie', () => {
    useCheeseCutterStore.setState({ orderCursor: 3 });
    key('Backspace'); expect(S().playbackMark).toEqual([3, 3, 3]);
    useCheeseCutterStore.setState({ orderCursor: 0 });
    S().setSequenceCell(0, 0, 'instrument', 9);
    key('Enter'); expect(S().currentInstrument).toBe(9);
    key(','); expect(rows()[0].tied).toBe(true);
  });

  it('Ctrl+S saves, Ctrl+R redoes', () => {
    expect(key('s', { ctrlKey: true })).toBe(true);
    expect(transport.saveSong).toHaveBeenCalledOnce();
    expect(key('r', { ctrlKey: true })).toBe(true);
  });

  it('global scheme on: transport keys are not claimed', () => {
    expect(handleCheeseCutterKey(new KeyboardEvent('keydown', { key: 'F1' }), false, true)).toBe(false);
    expect(transport.ccPlayFrom).not.toHaveBeenCalled();
  });
});
