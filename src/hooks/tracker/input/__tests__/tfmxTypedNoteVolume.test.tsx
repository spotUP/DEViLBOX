/**
 * A TFMX note always has a volume and an empty cell's 0 is the quietest one, so a note typed on an empty row
 * was far quieter than its key. Typing now writes the volume the key sounds with; a cell that has a note keeps its own.
 */
import { it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { useTrackerStore, useCursorStore, useInstrumentStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { useNoteInput } from '../useNoteInput';

const cell = () => {
  const st = useTrackerStore.getState();
  return st.patterns[st.currentPatternIndex].channels[0].rows[4];
};

it.each([
  { what: 'a TFMX note on an empty cell gets the volume of its key', macro: 7, before: { note: 0, volume: 0 }, volume: 24 },
  { what: 'a TFMX note over a note keeps the volume of the cell', macro: 7, before: { note: 30, volume: 12 }, volume: 12 },
  { what: 'an instrument of another format writes no volume', macro: undefined, before: { note: 0, volume: 0 }, volume: 0 },
])('$what', ({ macro, before, volume }) => {
  const instrument = { ...useInstrumentStore.getState().instruments[0], id: 1, metadata: { tfmxMacroIndex: macro } };
  useInstrumentStore.setState({ instruments: [instrument] as never, currentInstrumentId: 1 });
  useFormatStore.setState({ tfmxNative: { patterns: [[{ type: 'note', macro: 7, relVol: 6 }]] } } as never);
  useCursorStore.setState({ cursor: { channelIndex: 0, rowIndex: 4, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } });
  useTrackerStore.getState().setCell(0, 4, before);
  const cursorRef = { current: useCursorStore.getState().cursor };
  const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
  result.current.enterNote('C', 3);
  expect(cell().note).toBeGreaterThan(30);
  expect(cell().volume).toBe(volume);
});
