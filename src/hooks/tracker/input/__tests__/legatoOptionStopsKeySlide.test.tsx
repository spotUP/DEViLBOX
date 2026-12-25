/**
 * The Auto Legato (Atek303) and Legato Slide (MiniTone303) switches did nothing: a key pressed while another was held
 * always slid, because the keyboard sends the slide itself and the engine takes it as a TD-3 slide step.
 */
import { it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const engine = vi.hoisted(() => ({ triggerNoteAttack: vi.fn(), triggerPolyNoteAttack: vi.fn(), releaseNote: vi.fn(), triggerPolyNoteRelease: vi.fn() }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));
vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { useInstrumentStore } from '@stores';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useNoteInput } from '../useNoteInput';

it.each([
  { synthType: 'Atek303', record: { atek303: { autoLegato: 1 } }, slides: true },
  { synthType: 'Atek303', record: { atek303: { autoLegato: 0 } }, slides: false },
  { synthType: 'Atek303', record: {}, slides: true },
  { synthType: 'MiniTone303', record: { miniTone303: { legato: 1 } }, slides: true },
  { synthType: 'MiniTone303', record: { miniTone303: { legato: 0 } }, slides: false },
  { synthType: 'Bass303', record: {}, slides: true },
])('$synthType $record: an overlapping key slides = $slides', ({ synthType, record, slides }) => {
  vi.clearAllMocks();
  useSettingsStore.setState({ midiPolyphonic: false });
  const instrument = { id: 1, name: synthType, type: 'synth', synthType, ...record };
  useInstrumentStore.setState({ instruments: [instrument] as never, currentInstrumentId: 1 });
  const cursorRef = { current: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 } };
  const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
  result.current.previewNote('C', 3, 'z');
  result.current.previewNote('E', 3, 'x');
  expect(engine.triggerNoteAttack.mock.calls.map((c) => c[7])).toEqual([false, slides]);
  // With the slide off the first key is a note of its own, so letting go of it releases it.
  result.current.handleKeyUp(new KeyboardEvent('keyup', { key: 'z' }));
  expect(engine.releaseNote).toHaveBeenCalledTimes(slides ? 0 : 1);
});
