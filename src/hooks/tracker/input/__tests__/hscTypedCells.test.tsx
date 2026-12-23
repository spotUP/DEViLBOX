/**
 * HSC-Tracker changes the instrument on a row of its own and has one kind of effect, a plain byte. A typed note took the
 * selected instrument with it and a typed effect a command number, so the format refused both. Typing now writes what a cell can hold.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { useCursorStore, useEditorStore, useInstrumentStore, useTrackerStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { HSC_EFFECT } from '@/lib/import/formats/cmfEffectGlyphs';
import { HSC_PATTERN_BYTES, HSC_PATTERNS_AT, hscGrid } from '@/lib/import/formats/hscGrid';
import { useEffectInput } from '../useEffectInput';
import { useNoteInput } from '../useNoteInput';

const cell = () => {
  const st = useTrackerStore.getState();
  return st.patterns[st.currentPatternIndex].channels[0].rows[4];
};
type Column = 'note' | 'effTyp' | 'effParam';
const at = (columnType: Column, digitIndex = 0) => {
  const cursor = { channelIndex: 0, rowIndex: 4, noteColumnIndex: 0, columnType, digitIndex };
  useCursorStore.setState({ cursor });
  return { cursorRef: { current: cursor }, selectionRef: { current: null } } as never;
};
const key = (k: string) => new KeyboardEvent('keydown', { key: k });

beforeEach(() => {
  const instrument = { ...useInstrumentStore.getState().instruments[0], id: 1 };
  useInstrumentStore.setState({ instruments: [instrument] as never, currentInstrumentId: 1 });
  useFormatStore.setState({ uadePatternLayout: hscGrid(new Uint8Array(HSC_PATTERNS_AT + HSC_PATTERN_BYTES), 'a.hsc')!.layout } as never);
  useEditorStore.setState({ recordMode: true });
  useTrackerStore.getState().setCell(0, 4, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 });
});

it('a typed note is stored without an instrument', () => {
  renderHook(() => useNoteInput(at('note'))).result.current.enterNote('C', 3);
  expect(cell().note).toBeGreaterThan(0);
  expect(cell().instrument).toBe(0);
});

it('a typed effect digit is the effect byte of the format', () => {
  renderHook(() => useEffectInput(at('effParam'))).result.current.handleKeyDown(key('a'));
  renderHook(() => useEffectInput(at('effParam', 1))).result.current.handleKeyDown(key('5'));
  expect([cell().effTyp, cell().eff]).toEqual([HSC_EFFECT, 0xa5]);
  renderHook(() => useEffectInput(at('effTyp'))).result.current.handleKeyDown(key('f'));
  expect([cell().effTyp, cell().eff]).toEqual([HSC_EFFECT, 0xa5]);
});
