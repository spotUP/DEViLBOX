/**
 * Record Release: a key let go on the row of its own note overwrote that note with the note off, so a short tap
 * while recording left no note. The keyboard now ends its notes as MIDI and the Up Rough Ting pads do.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const engine = vi.hoisted(() => ({ triggerNoteAttack: vi.fn(), triggerPolyNoteAttack: vi.fn(), releaseNote: vi.fn(), triggerPolyNoteRelease: vi.fn() }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));

import { useCursorStore, useInstrumentStore, useTrackerStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { setPlayingPattern } from '@stores/useSplitPatternStore';
import { keyNoteValue } from '@/lib/tracker/noteValue';
import { useNoteInput } from '../useNoteInput';

const OFF = 97, C = keyNoteValue('C', 3), D = keyNoteValue('D', 3);
const written = (): string[] => {
  const s = useTrackerStore.getState();
  return s.patterns[s.currentPatternIndex].channels.flatMap((c, ch) => c.rows.flatMap((r, row) => (r.note ? [`${ch}:${row}:${r.note}`] : [])));
};
const playAt = (currentRow: number): void => act(() => useTransportStore.setState({ isPlaying: true, currentRow }));
const start = () => {
  const cursorRef = { get current() { return useCursorStore.getState().cursor; } };
  const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
  return {
    down: (key: string) => act(() => { result.current.handleKeyDown(new KeyboardEvent('keydown', { key })); }),
    up: (key: string) => act(() => { result.current.handleKeyUp(new KeyboardEvent('keyup', { key })); }),
  };
};

beforeEach(() => {
  useTrackerStore.getState().reset();
  useTransportStore.setState({ isPlaying: false, isLooping: true, currentRow: 0 });
  useEditorStore.getState().resetKeyTracking();
  useEditorStore.setState({ recordMode: true, recReleaseEnabled: true, multiRecEnabled: false, recQuantEnabled: false, insertMode: false, editStep: 1, currentOctave: 3 });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note' } }));
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'one', type: 'synth', synthType: 'Synth' }] as never, currentInstrumentId: 1 });
  setPlayingPattern(useTrackerStore.getState().currentPatternIndex);
});

it('keeps the note of a key let go on its own row and puts the note off on the next row', () => {
  const key = start();
  playAt(4);
  key.down('z');
  key.up('z');
  expect(written()).toEqual([`0:4:${C}`, `0:5:${OFF}`]);
});

it('puts the note off on the row that sounds when the key is let go later', () => {
  const key = start();
  playAt(4);
  key.down('z');
  playAt(7);
  key.up('z');
  expect(written()).toEqual([`0:4:${C}`, `0:7:${OFF}`]);
});

it('records a chord with multi-channel record and ends each note in its own channel', () => {
  useEditorStore.setState({ multiRecEnabled: true });
  const key = start();
  playAt(3);
  key.down('z');
  key.down('x');
  playAt(6);
  key.up('z');
  playAt(8);
  key.up('x');
  expect(written()).toEqual([`0:3:${C}`, `0:6:${OFF}`, `1:3:${D}`, `1:8:${OFF}`]);
});

it('writes a note off for a key pressed before Record went on', () => {
  useEditorStore.setState({ recordMode: false });
  const key = start();
  playAt(4);
  key.down('z');
  act(() => useEditorStore.setState({ recordMode: true }));
  key.up('z');
  expect(written()).toEqual([`0:4:${OFF}`]);
});

it('writes no note off in step entry, and moves by the edit step', () => {
  useEditorStore.setState({ editStep: 2 });
  const key = start();
  key.down('z');
  key.up('z');
  expect(written()).toEqual([`0:0:${C}`]);
  expect(useCursorStore.getState().cursor.rowIndex).toBe(2);
});

it('writes no note off with Record Release off', () => {
  useEditorStore.setState({ recReleaseEnabled: false });
  const key = start();
  playAt(4);
  key.down('z');
  playAt(7);
  key.up('z');
  expect(written()).toEqual([`0:4:${C}`]);
});
