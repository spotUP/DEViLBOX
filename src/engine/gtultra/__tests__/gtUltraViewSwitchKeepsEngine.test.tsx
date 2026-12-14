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
    // since f307edc621 every mount asks for the engine (startGTUltraEngine reuses a live one)
    // and no view unmount disposes it, so Grid, Piano Roll and Matrix keep playing
    expect(start).toHaveBeenCalledTimes(2);

    daw.unmount();
    vi.runAllTimers();
    expect(stop).not.toHaveBeenCalled();
  });
});
