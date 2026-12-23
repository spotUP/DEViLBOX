/**
 * The velocity column of a SunVox song ends at 81 (hexadecimal), the module column at FF, or at FFFF in a song
 * with that many modules. The grid took
 * any velocity byte, so it showed a value SunVox never got, and stopped module numbers at 80.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { useTrackerStore, useCursorStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useEffectInput } from '../useEffectInput';

function type(columnType: 'volume' | 'instrument', keys: string) {
  useEditorStore.setState({ recordMode: true, editStep: 0 });
  [...keys].forEach((key, digitIndex) => {
    useCursorStore.setState({ cursor: { channelIndex: 0, rowIndex: 4, noteColumnIndex: 0, columnType, digitIndex } });
    const cursorRef = { current: useCursorStore.getState().cursor };
    const { result } = renderHook(() => useEffectInput({ cursorRef, selectionRef: { current: null } } as never));
    result.current.handleKeyDown(new KeyboardEvent('keydown', { key }));
  });
  return useTrackerStore.getState().patterns[0].channels[0].rows[4][columnType];
}

describe('Typing in the columns of a SunVox song', () => {
  it('keeps velocity at 81 and lets module numbers reach FF', () => {
    useEditorStore.getState().setActiveBehavior('fasttracker2');
    useTrackerStore.setState((state) => {
      state.patterns[0].channels[0].channelMeta = {
        importedFromMOD: false, effectCols: 2, effectNotation: 'furnace', volumeHex: true,
        sunvoxSource: { pattern: 0, track: 0, line: 0, lines: 64, data: 0 },
      };
    });
    expect(type('volume', '41')).toBe(0x41);
    expect(type('volume', '95')).toBe(0x81);
    expect(type('instrument', '9c')).toBe(0x9c);
    useTrackerStore.setState((state) => { state.patterns[0].channels[0].channelMeta!.instrumentDigits = 4; });
    expect(type('instrument', '12ab')).toBe(0x12ab);
    expect(type('instrument', 'ffff')).toBe(0xffff);
  });
});
