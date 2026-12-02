import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { computeEffectiveSongOrder } from '@/lib/tracker/playbackOrder';

// Order [0,1,2,3] over four patterns, cursor on position `cur`.
function setup(cur: number): void {
  const s = useTrackerStore.getState();
  while (useTrackerStore.getState().patterns.length < 4) s.importPattern(structuredClone(s.patterns[0]));
  useTrackerStore.setState({ patternOrder: [0, 1, 2, 3], currentPositionIndex: cur, currentPatternIndex: cur });
}

function expectPlayable(): void {
  const s = useTrackerStore.getState();
  expect(s.currentPositionIndex).toBeGreaterThanOrEqual(0);
  expect(s.currentPositionIndex).toBeLessThan(s.patternOrder.length);
  expect(s.currentPatternIndex).toBe(s.patternOrder[s.currentPositionIndex]);
  // Playback with the module's import-time length (4) must stay inside the edited order.
  const eff = computeEffectiveSongOrder(false, s.patternOrder, s.currentPositionIndex, 4);
  expect(eff.songLength).toBe(s.patternOrder.length);
  for (let p = 0; p < eff.songLength; p++) expect(s.patterns[eff.songPositions[p]]).toBeDefined();
}

describe('removeFromOrder keeps the song playable', () => {
  beforeEach(() => setup(2));

  it('removes the first position, cursor stays on the same entry', () => {
    useTrackerStore.getState().removeFromOrder(0);
    expect(useTrackerStore.getState().patternOrder).toEqual([1, 2, 3]);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(1);
    expectPlayable();
  });

  it('removes a middle position', () => {
    useTrackerStore.getState().removeFromOrder(1);
    expect(useTrackerStore.getState().patternOrder).toEqual([0, 2, 3]);
    expectPlayable();
  });

  it('removes the last position', () => {
    setup(3);
    useTrackerStore.getState().removeFromOrder(3);
    expect(useTrackerStore.getState().patternOrder).toEqual([0, 1, 2]);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(2);
    expectPlayable();
  });

  it('removes the current position, cursor takes what moved into it', () => {
    useTrackerStore.getState().removeFromOrder(2);
    expect(useTrackerStore.getState().patternOrder).toEqual([0, 1, 3]);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(2);
    expect(useTrackerStore.getState().currentPatternIndex).toBe(3);
    expectPlayable();
  });
});
