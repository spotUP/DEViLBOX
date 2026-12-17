import { describe, it, expect, vi } from 'vitest';

// Fake replayer playing Play Pattern on song position 0: a loop range of one position.
const fake = vi.hoisted(() => {
  const calls: string[] = [];
  const r = {
    loop: { start: 0, end: 0 } as { start: number; end: number } | null,
    pos: 0,
    isPlaying: () => true,
    getCurrentPosition: () => r.pos,
    isPatternLoopActive: () => r.loop !== null,
    setPatternLoop: (start: number, end: number) => { calls.push(`loop ${start}-${end}`); r.loop = { start, end }; },
    seekTo: (songPos: number) => {
      calls.push(`seek ${songPos}`);
      // The loop guard (enforcePatternLoopOnEngine) seeks back when the position leaves the range.
      r.pos = r.loop && (songPos < r.loop.start || songPos > r.loop.end) ? r.loop.start : songPos;
    },
  };
  return { r, calls };
});
vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => fake.r,
  peekTrackerReplayer: () => fake.r,
}));

import { useTrackerStore } from '../useTrackerStore';

describe('song position during Play Pattern', () => {
  it('changes the playing position and moves the pattern loop with it', () => {
    const st = useTrackerStore.getState();
    st.addPattern?.();
    st.setPatternOrder([0, 1, 0]);
    useTrackerStore.setState({ currentPositionIndex: 0 });

    useTrackerStore.getState().setCurrentPosition(1);

    expect(useTrackerStore.getState().currentPositionIndex).toBe(1);
    expect(fake.r.loop).toEqual({ start: 1, end: 1 });
    expect(fake.r.pos).toBe(1);
    expect(fake.calls).toEqual(['loop 1-1', 'seek 1']);
  });
});
