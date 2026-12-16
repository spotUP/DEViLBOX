/**
 * The window key handler (useTrackerInput + useNoteInput) must not re-render on every played row.
 * It is mounted by useTrackerView inside TrackerView: a currentRow subscription re-rendered the whole
 * tracker view and its pattern editor about 8 times a second. Each pass rewrote the channel-name inputs
 * (React resets `type` / `name` on every input update), which dirtied layout, so the next layout read
 * paid a full 70-130 ms document layout: the pattern stutter (owner 2026-12-16, DUB-1 song).
 * The play row is read with useTransportStore.getState() at key time instead.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/TrackerReplayer', () => {
  const replayer = new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) });
  return { getTrackerReplayer: () => replayer, peekTrackerReplayer: () => null };
});

import { useTrackerInput } from '@/hooks/tracker/useTrackerInput';
import { useTransportStore } from '@stores';

describe('play row advance', () => {
  it('does not re-render the tracker key handler', () => {
    let renders = 0;
    const { unmount } = renderHook(() => { renders++; useTrackerInput(); });
    const before = renders;
    act(() => {
      for (let row = 1; row <= 16; row++) useTransportStore.setState({ currentRow: row });
    });
    expect(renders).toBe(before);
    unmount();
  });
});
