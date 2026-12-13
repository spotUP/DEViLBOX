/**
 * Switching GoatTracker Ultra to the DAW view keeps the song playing. TrackerView
 * mounts GTUltraView in a different tree for DAW, so the old view unmounts while
 * the new one mounts; the unmount used to dispose the playing engine, and the new
 * engine had no song (pendingSongData was already consumed): silence.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const start = vi.fn(async () => {});
const stop = vi.fn();
vi.mock('../startGTUltraEngine', () => ({ startGTUltraEngine: () => start(), stopGTUltraEngine: () => stop() }));
vi.mock('@/stores/useGTUltraStore', () => ({ useGTUltraStore: { getState: () => ({ engine: null }) } }));

import { useGTUltraEngineInit } from '../useGTUltraEngineInit';

describe('GT Ultra view switch', () => {
  beforeEach(() => { start.mockClear(); stop.mockClear(); vi.useFakeTimers(); });

  it('keeps the engine when one GTUltraView unmounts as the next mounts', () => {
    const pro = renderHook(() => useGTUltraEngineInit());
    pro.unmount();
    const daw = renderHook(() => useGTUltraEngineInit());
    vi.runAllTimers();
    expect(stop).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);

    daw.unmount();
    vi.runAllTimers();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
