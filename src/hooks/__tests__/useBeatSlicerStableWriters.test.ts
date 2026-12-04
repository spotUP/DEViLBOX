/**
 * Toggle and Knob keep the first handler they are given (toggleMemoIgnoresOnChange.test.tsx), so the
 * Beat Slicer's config writers must stay valid after the instrument or its sample changes. A captured
 * writer used to call the mount-time onSampleChange: switching Automatic Max Slices off on a second
 * instrument wrote maxSlices to the first one and the switch stayed on.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('../../engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock('@/hooks/useStemSeparation', () => ({
  useStemSeparation: () => ({ hasStems: false, isBusy: false, restoreFromCache: vi.fn(), getStemBuffer: () => null,
    canSeparate: () => false, separate: vi.fn() }),
}));

import { useBeatSlicer } from '../useBeatSlicer';
import type { InstrumentConfig } from '@typedefs/instrument';

const instrument = (id: number): InstrumentConfig => ({
  id, name: `Break ${id}`, type: 'sample', synthType: 'Sampler', volume: 0, pan: 0, effects: [],
  sample: { url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false,
    playbackRate: 1, sampleRate: 48000 },
} as unknown as InstrumentConfig);

describe('Beat Slicer writers captured at mount', () => {
  it('Automatic Max Slices off writes through the current instrument, not the mount-time one', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(
      ({ inst, onSampleChange }) => useBeatSlicer({ instrument: inst, audioBuffer: null, enabled: true,
        selectedSliceId: null, onSliceSelect: vi.fn(), onSampleChange }),
      { initialProps: { inst: instrument(1), onSampleChange: first } },
    );
    const captured = result.current.setAutomaticMaxSlices; // what a memo'd Toggle holds on to

    rerender({ inst: instrument(2), onSampleChange: second });
    act(() => captured(false));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second.mock.calls[0][0].sliceConfig.maxSlices).toEqual(expect.any(Number));
  });
});
