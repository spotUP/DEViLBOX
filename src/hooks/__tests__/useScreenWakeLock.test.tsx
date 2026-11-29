/**
 * The screen wake lock is held while a DJ deck plays, given back when it stops,
 * and taken again when a hidden tab comes back (the browser drops it on hide).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useScreenWakeLock } from '../useScreenWakeLock';
import { useDJStore } from '@/stores/useDJStore';

const flush = () => act(async () => { await Promise.resolve(); });

describe('useScreenWakeLock', () => {
  let held = 0;
  const request = vi.fn(async () => {
    held++;
    const sentinel = { released: false, release: async () => { sentinel.released = true; held--; } };
    return sentinel;
  });

  beforeEach(() => {
    held = 0;
    request.mockClear();
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    useDJStore.getState().setDeckState('A', { isPlaying: false });
  });

  it('holds the lock only while a deck plays', async () => {
    const { unmount } = renderHook(() => useScreenWakeLock());
    await flush();
    expect(held).toBe(0);

    act(() => useDJStore.getState().setDeckState('A', { isPlaying: true }));
    await flush();
    expect(held).toBe(1);

    act(() => useDJStore.getState().setDeckState('A', { isPlaying: false }));
    await flush();
    expect(held).toBe(0);
    unmount();
  });

  it('asks again when the tab becomes visible after the browser dropped the lock', async () => {
    act(() => useDJStore.getState().setDeckState('A', { isPlaying: true }));
    const { unmount } = renderHook(() => useScreenWakeLock());
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    const sentinel = await request.mock.results[0].value;
    await sentinel.release();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(held).toBe(1);
    unmount();
  });
});
